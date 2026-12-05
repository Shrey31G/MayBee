import { describe, expect, spyOn, test } from "bun:test";
import { retryOnConflict } from "../src/utils/retry.js";
import {
    api,
    balances,
    createMarket,
    createUser,
    getBaseUrl,
    placeOrder,
    pool,
    resolveMarket,
    TEST_PASSWORD,
    useTestApp,
} from "./helpers.js";

useTestApp();

const buy = (side, price, quantity, market_id) => ({ market_id, side, order_type: "buy", price, quantity });

describe("rate limits on /auth", () => {
    test("one IP gets 20 auth requests a minute, then 429 with Retry-After", async () => {
        for (let i = 0; i < 20; i += 1) {
            const res = await api("POST", "/api/v1/auth/signup", { body: {} }); // invalid, so cheap
            expect(res.status).toBe(400);
        }
        const res = await fetch(`${getBaseUrl()}/api/v1/auth/signup`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
        });
        expect(res.status).toBe(429);
        expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
        expect(await res.json()).toEqual({ error: "Too many requests, please try again later" });
    });

    test("one email gets 10 sign-in attempts per 15 minutes; other emails are unaffected", async () => {
        const victim = await createUser({ name: "victim" });
        const other = await createUser({ name: "other" });

        for (let i = 0; i < 10; i += 1) {
            const res = await api("POST", "/api/v1/auth/signin", { body: { email: victim.email, password: "wrong-password" } });
            expect(res.status).toBe(401);
        }
        const blocked = await api("POST", "/api/v1/auth/signin", { body: { email: victim.email, password: TEST_PASSWORD } });
        expect(blocked.status).toBe(429);

        const fine = await api("POST", "/api/v1/auth/signin", { body: { email: other.email, password: TEST_PASSWORD } });
        expect(fine.status).toBe(200);
    });
});

describe("timing-safe sign-in", () => {
    test("an unknown email still runs one password check, like a wrong password does", async () => {
        const user = await createUser();
        const verify = spyOn(Bun.password, "verify");
        try {
            const unknown = await api("POST", "/api/v1/auth/signin", { body: { email: "nobody@example.com", password: "whatever-pw" } });
            expect(unknown.status).toBe(401);
            expect(verify).toHaveBeenCalledTimes(1);

            const wrong = await api("POST", "/api/v1/auth/signin", { body: { email: user.email, password: "whatever-pw" } });
            expect(wrong.status).toBe(401);
            expect(verify).toHaveBeenCalledTimes(2);
            expect(unknown.body).toEqual(wrong.body);
        } finally {
            verify.mockRestore();
        }
    });
});

describe("lock timeout", () => {
    test("a write waiting on a busy market gives up after LOCK_TIMEOUT_MS with 503, and changes nothing", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const previous = process.env.LOCK_TIMEOUT_MS;
        process.env.LOCK_TIMEOUT_MS = "1500"; // the server runs in this process and reads it per request

        // another connection holds the market lock and doesn't let go
        const blocker = await pool.connect();
        try {
            await blocker.query("BEGIN");
            await blocker.query("SELECT id FROM markets WHERE id = $1 FOR UPDATE", [market.id]);

            const started = Date.now();
            const res = await placeOrder(user, buy("yes", 50, 1, market.id));

            expect(res.status).toBe(503);
            expect(res.body).toEqual({ error: "The server is busy, please try again" });
            expect(Date.now() - started).toBeGreaterThanOrEqual(1400);
        } finally {
            await blocker.query("ROLLBACK");
            blocker.release();
            if (previous === undefined) delete process.env.LOCK_TIMEOUT_MS;
            else process.env.LOCK_TIMEOUT_MS = previous;
        }
        expect(await balances(user.id)).toEqual({ available: 1000, locked: 0 });
    });
});

describe("Idempotency-Key on POST /orders", () => {
    const placeWithKey = (user, order, key) =>
        fetch(`${getBaseUrl()}/api/v1/orders`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${user.token}`,
                "content-type": "application/json",
                ...(key === undefined ? {} : { "idempotency-key": key }),
            },
            body: JSON.stringify(order),
        }).then(async (res) => ({ status: res.status, headers: res.headers, body: /** @type {any} */ (await res.json()) }));
    const countOrders = async () => Number((await pool.query("SELECT COUNT(*) FROM orders")).rows[0].count);

    test("sending the same request twice places one order and replays the first response", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const order = buy("yes", 40, 2, market.id);

        const first = await placeWithKey(user, order, "order-abc-1");
        const second = await placeWithKey(user, order, "order-abc-1");

        expect(first.status).toBe(201);
        expect(second.status).toBe(201);
        expect(second.body).toEqual(first.body);
        expect(second.headers.get("idempotent-replayed")).toBe("true");
        expect(first.headers.get("idempotent-replayed")).toBeNull();
        expect(await countOrders()).toBe(1);
        expect(await balances(user.id)).toEqual({ available: 920, locked: 80 });
    });

    test("two parallel requests with the same key still place one order", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const order = buy("no", 30, 1, market.id);

        const [a, b] = await Promise.all([placeWithKey(user, order, "same-key"), placeWithKey(user, order, "same-key")]);

        expect([a.status, b.status]).toEqual([201, 201]);
        expect(a.body.order.id).toBe(b.body.order.id);
        expect(await countOrders()).toBe(1);
    });

    test("the same key with a different order is refused with 422", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        await placeWithKey(user, buy("yes", 40, 1, market.id), "k1");

        const res = await placeWithKey(user, buy("yes", 41, 1, market.id), "k1");

        expect(res.status).toBe(422);
        expect(res.body).toEqual({ error: "This Idempotency-Key was already used for a different request" });
        expect(await countOrders()).toBe(1);
    });

    test("keys belong to one user; without a key every request is a new order", async () => {
        const market = await createMarket();
        const alice = await createUser({ name: "alice", funds: 1000 });
        const bob = await createUser({ name: "bob", funds: 1000 });
        const order = buy("yes", 40, 1, market.id);

        await placeWithKey(alice, order, "shared");
        await placeWithKey(bob, order, "shared");
        await placeWithKey(alice, order);
        await placeWithKey(alice, order);

        expect(await countOrders()).toBe(4);
    });

    test("a failed request isn't remembered, so the same key works once it can succeed", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 10 });
        const order = buy("yes", 40, 1, market.id);

        expect((await placeWithKey(user, order, "retry-me")).status).toBe(400); // not enough money
        await pool.query("UPDATE users SET available_balance = available_balance + 100 WHERE id = $1", [user.id]);
        await pool.query(
            "INSERT INTO wallet_events (user_id, amount, account, trxn_type) VALUES ($1, 100, 'available', 'onramp')",
            [user.id]
        );

        expect((await placeWithKey(user, order, "retry-me")).status).toBe(201);
    });

    test.each([["empty", ""], ["too long", "k".repeat(256)]])("rejects a %s key with 400", async (_label, key) => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const res = await placeWithKey(user, buy("yes", 40, 1, market.id), key);
        expect(res.status).toBe(400);
        expect(res.body.details[0].field).toBe("idempotency-key");
    });
});

describe("retryOnConflict", () => {
    const fakeRes = () => {
        const res = { statusCode: 200, body: null };
        res.status = (code) => { res.statusCode = code; return res; };
        res.json = (body) => { res.body = body; return res; };
        return res;
    };
    const deadlock = Object.assign(new Error("deadlock detected"), { code: "40P01" });

    test("runs the request again after a deadlock and returns the successful answer", async () => {
        let calls = 0;
        const handler = retryOnConflict(async (req, res) => {
            calls += 1;
            if (calls < 3) throw deadlock;
            return res.status(201).json({ ok: true });
        });
        const res = fakeRes();
        await handler({ method: "POST", originalUrl: "/x" }, res);
        expect(calls).toBe(3);
        expect(res.statusCode).toBe(201);
    });

    test("gives up with 503 after 3 attempts", async () => {
        let calls = 0;
        const handler = retryOnConflict(async () => { calls += 1; throw deadlock; });
        const res = fakeRes();
        await handler({ method: "POST", originalUrl: "/x" }, res);
        expect(calls).toBe(3);
        expect(res.statusCode).toBe(503);
        expect(res.body).toEqual({ error: "The server is busy, please try again" });
    });

    test("doesn't retry other errors", async () => {
        let calls = 0;
        const handler = retryOnConflict(async () => { calls += 1; throw new Error("boom"); });
        await expect(handler({}, fakeRes())).rejects.toThrow("boom");
        expect(calls).toBe(1);
    });
});

describe("error format", () => {
    test("every error response is JSON shaped { error, details? }", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 10 });
        const admin = await createUser({ role: "admin" });
        await resolveMarket(market.id, "yes");
        const other = await createMarket({ title: "Another market here?" });

        const responses = {
            "validation 400": await api("POST", "/api/v1/auth/signup", { body: { email: "x" } }),
            "query 400": await api("GET", "/api/v1/orders?status=nope", { token: user.token }),
            "url id 400": await api("GET", "/api/v1/markets/abc"),
            "malformed JSON 400": await api("POST", "/api/v1/orders", { token: user.token, body: "{oops" }),
            "business 400": await placeOrder(user, buy("yes", 50, 1, other.id)),
            "401": await api("GET", "/api/v1/user/profile"),
            "403": await api("GET", "/api/v1/admin/reconcile", { token: user.token }),
            "404 route": await api("GET", "/api/v1/nope"),
            "404 market": await api("GET", "/api/v1/markets/999"),
            "409": await api("POST", `/api/v1/markets/${market.id}/resolve`, { token: admin.token, body: { outcome: "no" } }),
            "413": await api("POST", "/api/v1/orders", { token: user.token, body: JSON.stringify({ pad: "x".repeat(200_000) }) }),
        };

        for (const [label, res] of Object.entries(responses)) {
            expect({ label, status: res.status >= 400 }).toEqual({ label, status: true });
            expect({ label, error: typeof res.body?.error }).toEqual({ label, error: "string" });
            for (const key of Object.keys(res.body)) {
                expect({ label, key, allowed: ["error", "details"].includes(key) }).toEqual({ label, key, allowed: true });
            }
            if (res.body.details) {
                for (const detail of res.body.details) {
                    expect(Object.keys(detail).sort()).toEqual(["error", "field"]);
                }
            }
        }
        expect(responses["413"].status).toBe(413);
    });
});

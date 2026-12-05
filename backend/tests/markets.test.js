import { describe, expect, test } from "bun:test";
import {
    api,
    balances,
    createMarket,
    createUser,
    expireMarket,
    getMarketRow,
    holdings,
    ledger,
    resolveMarket,
    split,
    useTestApp,
} from "./helpers.js";

useTestApp();

const inOneHour = () => new Date(Date.now() + 60 * 60 * 1000);

describe("create market", () => {
    const valid = () => ({ title: "Will it rain in Mumbai tomorrow?", expiry: inOneHour(), categories: ["weather"] });

    test("an admin creates a market with its categories", async () => {
        const admin = await createUser({ role: "admin" });
        const expiry = inOneHour();
        const res = await api("POST", "/api/v1/markets", {
            token: admin.token,
            body: { title: "Will it rain in Mumbai tomorrow?", expiry, categories: ["weather", "culture"] },
        });

        expect(res.status).toBe(201);
        expect(res.body.market).toMatchObject({
            title: "Will it rain in Mumbai tomorrow?",
            categories: ["weather", "culture"],
            creator_id: admin.id,
            total_issued: 0,
            resolution: null,
        });
        expect(new Date(res.body.market.expiry).getTime()).toBe(expiry.getTime());
    });

    test("a category listed twice is kept once", async () => {
        const admin = await createUser({ role: "admin" });
        const res = await api("POST", "/api/v1/markets", {
            token: admin.token,
            body: { ...valid(), categories: ["crypto", "crypto", "finance"] },
        });
        expect(res.status).toBe(201);
        expect(res.body.market.categories).toEqual(["crypto", "finance"]);
    });

    test("a normal user gets 403", async () => {
        const user = await createUser();
        const res = await api("POST", "/api/v1/markets", { token: user.token, body: valid() });
        expect(res.status).toBe(403);
    });

    test.each([
        ["expiry in the past", { expiry: new Date(Date.now() - 1000) }],
        ["title too short", { title: "Rain?" }],
        ["missing expiry", { expiry: undefined }],
        ["missing categories", { categories: undefined }],
        ["no categories", { categories: [] }],
        ["an unknown category", { categories: ["weather", "gossip"] }],
        ["four categories", { categories: ["weather", "culture", "sports", "politics"] }],
    ])("rejects %s with 400", async (_label, patch) => {
        const admin = await createUser({ role: "admin" });
        const res = await api("POST", "/api/v1/markets", { token: admin.token, body: { ...valid(), ...patch } });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Validation failed");
    });

    test("listing is public and newest first", async () => {
        const admin = await createUser({ role: "admin" });
        const first = await createMarket({ title: "First market question?", admin });
        const second = await createMarket({ title: "Second market question?", admin });

        const res = await api("GET", "/api/v1/markets");
        expect(res.status).toBe(200);
        expect(res.body.markets.map((m) => m.id)).toEqual([second.id, first.id]);
    });
});

describe("split", () => {
    test("pays 100¢ per pair and gets 1 YES + 1 NO, issuing new contracts", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });

        const res = await split(user, market.id, 3);

        expect(res.status).toBe(201);
        expect(await balances(user.id)).toEqual({ available: 700, locked: 0 });
        expect(await holdings(user.id, market.id)).toEqual({
            yes: { available: 3, locked: 0 },
            no: { available: 3, locked: 0 },
        });
        expect((await getMarketRow(market.id)).total_issued).toBe(3);
        expect((await ledger(user.id)).at(-1)).toMatchObject({
            amount: -300,
            account: "available",
            trxn_type: "split",
            market_id: market.id,
        });
    });

    test("splitting twice adds to the same position", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        await split(user, market.id, 2);
        await split(user, market.id, 5);

        expect(await holdings(user.id, market.id)).toEqual({
            yes: { available: 7, locked: 0 },
            no: { available: 7, locked: 0 },
        });
        expect((await getMarketRow(market.id)).total_issued).toBe(7);
    });

    test("not enough money → 400 and nothing changes", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 250 });

        const res = await split(user, market.id, 3);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: "Insufficient balance" });
        expect(await balances(user.id)).toEqual({ available: 250, locked: 0 });
        expect((await getMarketRow(market.id)).total_issued).toBe(0);
    });

    test("unknown market → 404", async () => {
        const user = await createUser({ funds: 1000 });
        const res = await split(user, 999, 1);
        expect(res.status).toBe(404);
    });

    test("expired market → 400 'Market has expired'", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        await expireMarket(market.id);

        const res = await split(user, market.id, 1);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: "Market has expired" });
        expect(await balances(user.id)).toEqual({ available: 1000, locked: 0 });
    });

    test("resolved market → 400", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        expect((await resolveMarket(market.id, "no")).status).toBe(200);

        const res = await split(user, market.id, 1);
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: "Market already resolved" });
    });

    test.each([0, -1, 1.5, "2"])("rejects quantity %p with 400", async (quantity) => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const res = await split(user, market.id, quantity);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Validation failed");
    });

    test.each(["abc", "0", "1.5"])("rejects market id %p in the URL with 400", async (id) => {
        const user = await createUser({ funds: 1000 });
        const res = await split(user, id, 1);
        expect(res.status).toBe(400);
        expect(res.body.details[0].field).toBe("id");
    });

    test("requires auth", async () => {
        const res = await api("POST", "/api/v1/markets/1/split", { body: { quantity: 1 } });
        expect(res.status).toBe(401);
    });
});

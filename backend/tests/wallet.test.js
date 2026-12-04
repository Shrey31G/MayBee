import { describe, expect, test } from "bun:test";
import { api, balances, createUser, ledger, useTestApp } from "./helpers.js";

useTestApp();

const onramp = (user, body) => api("POST", "/api/v1/user/onramp", { token: user.token, body });

describe("onramp (demo money)", () => {
    test("adds to the available balance with exactly one ledger row", async () => {
        const user = await createUser();
        const res = await onramp(user, { amount: 2500 });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ available_balance: 2500, amount: 2500 });
        expect(await balances(user.id)).toEqual({ available: 2500, locked: 0 });
        expect(await ledger(user.id)).toEqual([
            { amount: 2500, account: "available", trxn_type: "onramp", market_id: null, order_id: null, fills_id: null },
        ]);
    });

    test("several onramps add up", async () => {
        const user = await createUser();
        await onramp(user, { amount: 1000 });
        const res = await onramp(user, { amount: 234 });

        expect(res.body.available_balance).toBe(1234);
        expect(await balances(user.id)).toEqual({ available: 1234, locked: 0 });
    });

    test.each([0, -100, 12.5, "100", 1_000_001, null])("rejects amount %p with 400", async (amount) => {
        const user = await createUser();
        const res = await onramp(user, { amount });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Validation failed");
        expect(await balances(user.id)).toEqual({ available: 0, locked: 0 });
    });

    test("rejects a missing body with 400", async () => {
        const user = await createUser();
        const res = await api("POST", "/api/v1/user/onramp", { token: user.token });
        expect(res.status).toBe(400);
    });

    test("requires auth", async () => {
        const res = await api("POST", "/api/v1/user/onramp", { body: { amount: 100 } });
        expect(res.status).toBe(401);
    });
});

describe("transaction history", () => {
    test("lists only my ledger rows, newest first", async () => {
        const alice = await createUser({ name: "alice", funds: 100 });
        await onramp(alice, { amount: 200 });
        await createUser({ name: "bob", funds: 999 });

        const res = await api("GET", "/api/v1/user/transactions", { token: alice.token });
        expect(res.status).toBe(200);
        expect(res.body.transactions.map((t) => t.amount)).toEqual([200, 100]);
    });

    test("requires auth", async () => {
        expect((await api("GET", "/api/v1/user/transactions")).status).toBe(401);
    });
});

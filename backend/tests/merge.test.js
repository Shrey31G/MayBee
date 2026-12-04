import { describe, expect, test } from "bun:test";
import {
    api,
    balances,
    createHolder,
    createUser,
    createMarket,
    expireMarket,
    getMarketRow,
    holdings,
    ledger,
    merge,
    placeOrder,
    useTestApp,
} from "./helpers.js";

useTestApp();

const buy = (side, price, quantity, market_id) => ({ market_id, side, order_type: "buy", price, quantity });
const sell = (side, price, quantity, market_id) => ({ market_id, side, order_type: "sell", price, quantity });

describe("merge", () => {
    test("gives back 100¢ per pair, takes 1 YES + 1 NO each, and reduces total_issued", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 5);

        const res = await merge(holder, market.id, 3);

        expect(res.status).toBe(201);
        expect(await balances(holder.id)).toEqual({ available: 300, locked: 0 });
        expect(await holdings(holder.id, market.id)).toEqual({
            yes: { available: 2, locked: 0 },
            no: { available: 2, locked: 0 },
        });
        expect((await getMarketRow(market.id)).total_issued).toBe(2);
        expect((await ledger(holder.id)).at(-1)).toMatchObject({
            amount: 300,
            account: "available",
            trxn_type: "merge",
            market_id: market.id,
        });
    });

    test("needs enough of both sides: 400 and nothing changes", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 3, { name: "holder" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        await placeOrder(holder, sell("yes", 50, 2, market.id));
        await placeOrder(buyer, buy("yes", 50, 2, market.id)); // holder now has 1 YES, 3 NO

        const res = await merge(holder, market.id, 2);

        expect(res.status).toBe(400);
        expect(await holdings(holder.id, market.id)).toEqual({
            yes: { available: 1, locked: 0 },
            no: { available: 3, locked: 0 },
        });
        expect((await getMarketRow(market.id)).total_issued).toBe(3);
        expect(await balances(holder.id)).toEqual({ available: 100, locked: 0 });

        expect((await merge(holder, market.id, 1)).status).toBe(201);
    });

    test("contracts locked in an open SELL can't be merged", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 2);
        await placeOrder(holder, sell("yes", 60, 1, market.id));

        expect((await merge(holder, market.id, 2)).status).toBe(400);
        expect((await merge(holder, market.id, 1)).status).toBe(201);
        expect(await holdings(holder.id, market.id)).toEqual({
            yes: { available: 0, locked: 1 },
            no: { available: 1, locked: 0 },
        });
    });

    test("a user with no position at all gets 400", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        expect((await merge(user, market.id, 1)).status).toBe(400);
    });

    test("allowed after expiry", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 1);
        await expireMarket(market.id);

        expect((await merge(holder, market.id, 1)).status).toBe(201);
        expect(await balances(holder.id)).toEqual({ available: 100, locked: 0 });
    });

    test("unknown market → 404", async () => {
        const user = await createUser();
        expect((await merge(user, 999, 1)).status).toBe(404);
    });

    test.each([0, -1, 1.5, "1"])("rejects quantity %p with 400", async (quantity) => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 2);
        expect((await merge(holder, market.id, quantity)).status).toBe(400);
    });

    test("requires auth", async () => {
        expect((await api("POST", "/api/v1/markets/1/merge", { body: { quantity: 1 } })).status).toBe(401);
    });
});

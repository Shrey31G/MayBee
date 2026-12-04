import { describe, expect, test } from "bun:test";
import {
    api,
    balances,
    createHolder,
    createMarket,
    createUser,
    expireMarket,
    getMarketRow,
    holdings,
    ledger,
    merge,
    placeOrder,
    pool,
    resolveMarket,
    split,
    useTestApp,
} from "./helpers.js";

useTestApp();

const buy = (side, price, quantity, market_id) => ({ market_id, side, order_type: "buy", price, quantity });
const sell = (side, price, quantity, market_id) => ({ market_id, side, order_type: "sell", price, quantity });

describe("resolve market", () => {
    test("pays 100¢ per winning contract, one payout row per winner; losers get nothing", async () => {
        const market = await createMarket();
        const alice = await createHolder(market.id, 3, { name: "alice" });
        const bob = await createHolder(market.id, 2, { name: "bob" });
        const carol = await createUser({ name: "carol", funds: 1000 });
        // alice sells her 3 NO to carol at 40
        await placeOrder(alice, sell("no", 40, 3, market.id));
        await placeOrder(carol, buy("no", 40, 3, market.id));

        const res = await resolveMarket(market.id, "yes");

        expect(res.status).toBe(200);
        expect(res.body.market).toMatchObject({ id: market.id, resolution: "yes", total_issued: 5 });
        expect(res.body.payouts).toEqual([
            { user_id: alice.id, amount: 300 },
            { user_id: bob.id, amount: 200 },
        ]);
        expect(res.body.total_paid).toBe(500);

        expect(await balances(alice.id)).toEqual({ available: 420, locked: 0 }); // 120 from the sale + 300
        expect(await balances(bob.id)).toEqual({ available: 200, locked: 0 });
        expect(await balances(carol.id)).toEqual({ available: 880, locked: 0 });
        expect((await ledger(alice.id)).filter((r) => r.trxn_type === "payout")).toEqual([
            { amount: 300, account: "available", trxn_type: "payout", market_id: market.id, order_id: null, fills_id: null },
        ]);
        expect((await ledger(carol.id)).filter((r) => r.trxn_type === "payout")).toEqual([]);
        // holdings are kept as the record of who held what
        expect((await holdings(carol.id, market.id)).no).toEqual({ available: 3, locked: 0 });
    });

    test("cancels every open order first, then pays winners, including contracts that were locked in sells", async () => {
        const market = await createMarket();
        const alice = await createHolder(market.id, 4, { name: "alice" });
        const bob = await createUser({ name: "bob", funds: 1000 });
        const carol = await createUser({ name: "carol", funds: 1000 });
        await placeOrder(alice, sell("yes", 80, 3, market.id));
        await placeOrder(bob, buy("no", 30, 2, market.id));
        await placeOrder(carol, buy("yes", 20, 1, market.id));

        const res = await resolveMarket(market.id, "yes");

        expect(res.status).toBe(200);
        expect(res.body.cancelled_orders).toBe(3);
        expect(res.body.payouts).toEqual([{ user_id: alice.id, amount: 400 }]);
        expect(await holdings(alice.id, market.id)).toEqual({
            yes: { available: 4, locked: 0 },
            no: { available: 4, locked: 0 },
        });
        expect(await balances(alice.id)).toEqual({ available: 400, locked: 0 });
        expect(await balances(bob.id)).toEqual({ available: 1000, locked: 0 });
        expect(await balances(carol.id)).toEqual({ available: 1000, locked: 0 });

        const { rows } = await pool.query("SELECT DISTINCT order_status FROM orders WHERE market_id = $1", [market.id]);
        expect(rows).toEqual([{ order_status: "cancelled" }]);
    });

    test("resolving NO pays the NO holders", async () => {
        const market = await createMarket();
        const alice = await createHolder(market.id, 2, { name: "alice" });

        const res = await resolveMarket(market.id, "no");

        expect(res.body.payouts).toEqual([{ user_id: alice.id, amount: 200 }]);
        expect(await balances(alice.id)).toEqual({ available: 200, locked: 0 });
    });

    test("a market with nothing issued resolves with no payouts", async () => {
        const market = await createMarket();
        const res = await resolveMarket(market.id, "yes");
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ payouts: [], total_paid: 0, cancelled_orders: 0 });
    });

    test("works before and after expiry", async () => {
        const early = await createMarket({ title: "Resolved before it expires?" });
        const late = await createMarket({ title: "Resolved after it expires?" });
        await expireMarket(late.id);

        expect((await resolveMarket(early.id, "yes")).status).toBe(200);
        expect((await resolveMarket(late.id, "no")).status).toBe(200);
    });

    test("a market can only be resolved once: 409", async () => {
        const market = await createMarket();
        await createHolder(market.id, 1);
        expect((await resolveMarket(market.id, "yes")).status).toBe(200);

        const again = await resolveMarket(market.id, "no");

        expect(again.status).toBe(409);
        expect((await getMarketRow(market.id)).resolution).toBe("yes");
    });

    test("after resolution, orders, splits and merges are refused", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 2, { extraFunds: 1000 });
        await resolveMarket(market.id, "yes");

        const order = await placeOrder(holder, sell("yes", 50, 1, market.id));
        const splitRes = await split(holder, market.id, 1);
        const mergeRes = await merge(holder, market.id, 1);

        expect([order.status, splitRes.status, mergeRes.status]).toEqual([400, 400, 400]);
        expect(order.body).toEqual({ error: "Market has resolved" });
    });

    test("only admins can resolve: 403", async () => {
        const market = await createMarket();
        const user = await createUser();
        const res = await api("POST", `/api/v1/markets/${market.id}/resolve`, { token: user.token, body: { outcome: "yes" } });
        expect(res.status).toBe(403);
        expect((await getMarketRow(market.id)).resolution).toBeNull();
    });

    test.each([["maybe"], [undefined], ["YES"]])("rejects outcome %p with 400", async (outcome) => {
        const market = await createMarket();
        const res = await resolveMarket(market.id, outcome);
        expect(res.status).toBe(400);
    });

    test("unknown market → 404", async () => {
        expect((await resolveMarket(999, "yes")).status).toBe(404);
    });
});

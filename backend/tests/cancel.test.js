import { describe, expect, test } from "bun:test";
import {
    api,
    balances,
    cancelOrder,
    createHolder,
    createMarket,
    createUser,
    expireMarket,
    fillRows,
    getOrderRow,
    holdings,
    ledger,
    placeOrder,
    resolveMarket,
    useTestApp,
} from "./helpers.js";

useTestApp();

const buy = (side, price, quantity, market_id) => ({ market_id, side, order_type: "buy", price, quantity });
const sell = (side, price, quantity, market_id) => ({ market_id, side, order_type: "sell", price, quantity });
const cashRows = async (userId) =>
    (await ledger(userId)).map(({ amount, account, trxn_type }) => ({ amount, account, trxn_type }));

describe("cancel order", () => {
    test("cancelling a BUY moves its locked money back, with two cancel ledger rows", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const bid = await placeOrder(user, buy("yes", 40, 5, market.id));
        expect(await balances(user.id)).toEqual({ available: 800, locked: 200 });

        const res = await cancelOrder(user, bid.body.order.id);

        expect(res.status).toBe(200);
        expect(res.body.order).toMatchObject({ id: bid.body.order.id, order_status: "cancelled", remaining_quantity: 5 });
        expect(await balances(user.id)).toEqual({ available: 1000, locked: 0 });
        expect((await cashRows(user.id)).slice(-2)).toEqual([
            { amount: -200, account: "locked", trxn_type: "cancel" },
            { amount: 200, account: "available", trxn_type: "cancel" },
        ]);
    });

    test("cancelling a partially filled BUY gives back only the unfilled part", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 2, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        await placeOrder(seller, sell("yes", 40, 2, market.id));
        const bid = await placeOrder(buyer, buy("yes", 40, 5, market.id));
        expect(bid.body.order).toMatchObject({ order_status: "partially_filled", remaining_quantity: 3 });

        const res = await cancelOrder(buyer, bid.body.order.id);

        expect(res.status).toBe(200);
        expect(res.body.order).toMatchObject({ order_status: "cancelled", quantity: 5, remaining_quantity: 3 });
        expect(await balances(buyer.id)).toEqual({ available: 920, locked: 0 });
        // the 2 it bought stay bought
        expect((await holdings(buyer.id, market.id)).yes).toEqual({ available: 2, locked: 0 });
    });

    test("cancelling a SELL unlocks the contracts and writes no ledger row", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 4);
        const ask = await placeOrder(holder, sell("yes", 70, 3, market.id));
        expect((await holdings(holder.id, market.id)).yes).toEqual({ available: 1, locked: 3 });
        const ledgerRowsBefore = (await ledger(holder.id)).length;

        const res = await cancelOrder(holder, ask.body.order.id);

        expect(res.status).toBe(200);
        expect((await holdings(holder.id, market.id)).yes).toEqual({ available: 4, locked: 0 });
        expect((await ledger(holder.id)).length).toBe(ledgerRowsBefore);
    });

    test("a cancelled order leaves the book and no longer matches", async () => {
        const market = await createMarket();
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        const seller = await createHolder(market.id, 1, { name: "seller" });
        const bid = await placeOrder(buyer, buy("yes", 60, 1, market.id));
        await cancelOrder(buyer, bid.body.order.id);

        const ask = await placeOrder(seller, sell("yes", 50, 1, market.id));

        expect(ask.body.order.order_status).toBe("open");
        expect(await fillRows()).toEqual([]);
    });

    test("someone else's order gets the same 404 as a missing one", async () => {
        const market = await createMarket();
        const alice = await createUser({ name: "alice", funds: 1000 });
        const bob = await createUser({ name: "bob" });
        const bid = await placeOrder(alice, buy("yes", 40, 1, market.id));

        const notMine = await cancelOrder(bob, bid.body.order.id);
        const missing = await cancelOrder(bob, 999);

        expect(notMine.status).toBe(404);
        expect(missing.status).toBe(404);
        expect(notMine.body).toEqual(missing.body);
        expect(await getOrderRow(bid.body.order.id)).toMatchObject({ order_status: "open" });
    });

    test("a filled order can't be cancelled: 400", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 1, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        const ask = await placeOrder(seller, sell("yes", 50, 1, market.id));
        const bid = await placeOrder(buyer, buy("yes", 50, 1, market.id));

        for (const [user, order] of [[buyer, bid], [seller, ask]]) {
            const res = await cancelOrder(user, order.body.order.id);
            expect(res.status).toBe(400);
            expect(res.body.error).toContain("filled");
        }
    });

    test("cancelling twice: the second time is 400", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const bid = await placeOrder(user, buy("no", 30, 2, market.id));

        expect((await cancelOrder(user, bid.body.order.id)).status).toBe(200);
        const again = await cancelOrder(user, bid.body.order.id);

        expect(again.status).toBe(400);
        expect(again.body.error).toContain("cancelled");
        expect(await balances(user.id)).toEqual({ available: 1000, locked: 0 });
    });

    test("allowed after the market expires", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const bid = await placeOrder(user, buy("yes", 40, 1, market.id));
        await expireMarket(market.id);

        const res = await cancelOrder(user, bid.body.order.id);

        expect(res.status).toBe(200);
        expect(await balances(user.id)).toEqual({ available: 1000, locked: 0 });
    });

    test("refused once the market is resolved (resolve already cancelled it)", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const bid = await placeOrder(user, buy("yes", 40, 1, market.id));
        expect((await resolveMarket(market.id, "no")).status).toBe(200);

        const res = await cancelOrder(user, bid.body.order.id);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: "Market has resolved" });
    });

    test("rejects a bad order id with 400", async () => {
        const user = await createUser();
        const res = await cancelOrder(user, "abc");
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Validation failed");
    });

    test("requires auth", async () => {
        expect((await api("POST", "/api/v1/orders/1/cancel")).status).toBe(401);
    });
});

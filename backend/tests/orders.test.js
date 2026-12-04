import { describe, expect, spyOn, test } from "bun:test";
import {
    api,
    balances,
    createHolder,
    createMarket,
    createUser,
    expireMarket,
    fillRows,
    getMarketRow,
    getOrderRow,
    holdings,
    ledger,
    placeOrder,
    pool,
    resolveMarket,
    useTestApp,
} from "./helpers.js";

useTestApp();

const buy = (side, price, quantity, market_id) => ({ market_id, side, order_type: "buy", price, quantity });
const sell = (side, price, quantity, market_id) => ({ market_id, side, order_type: "sell", price, quantity });
const cashRows = async (userId) =>
    (await ledger(userId)).map(({ amount, account, trxn_type }) => ({ amount, account, trxn_type }));

describe("matching", () => {
    test("transfer: a BUY fills against a resting SELL on the same side at the maker's price", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 10, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });

        const ask = await placeOrder(seller, sell("yes", 60, 10, market.id));
        expect(ask.status).toBe(201);
        expect(ask.body.order).toMatchObject({ order_status: "open", remaining_quantity: 10 });
        expect(ask.body.fills).toEqual([]);
        // a SELL locks contracts and writes no ledger row
        expect(await holdings(seller.id, market.id)).toEqual({
            yes: { available: 0, locked: 10 },
            no: { available: 10, locked: 0 },
        });

        const bid = await placeOrder(buyer, buy("yes", 60, 10, market.id));
        expect(bid.status).toBe(201);
        expect(bid.body.order).toMatchObject({ order_status: "filled", remaining_quantity: 0 });
        expect(bid.body.fills).toHaveLength(1);

        expect(await fillRows()).toEqual([
            { maker_order_id: ask.body.order.id, taker_order_id: bid.body.order.id, quantity: 10, maker_price: 60, taker_price: 60 },
        ]);
        expect(await getOrderRow(ask.body.order.id)).toMatchObject({ order_status: "filled", remaining_quantity: 0 });

        expect(await balances(seller.id)).toEqual({ available: 600, locked: 0 });
        expect(await holdings(seller.id, market.id)).toEqual({
            yes: { available: 0, locked: 0 },
            no: { available: 10, locked: 0 },
        });
        expect(await balances(buyer.id)).toEqual({ available: 400, locked: 0 });
        expect((await holdings(buyer.id, market.id)).yes).toEqual({ available: 10, locked: 0 });
        // a transfer moves existing contracts; it creates none
        expect((await getMarketRow(market.id)).total_issued).toBe(10);
    });

    test("price improvement: a BUY at 60 against a SELL at 55 trades at 55 and refunds 5¢ per contract", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 4, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });

        await placeOrder(seller, sell("yes", 55, 4, market.id));
        const bid = await placeOrder(buyer, buy("yes", 60, 4, market.id));

        expect(bid.body.order.order_status).toBe("filled");
        expect(await fillRows()).toMatchObject([{ quantity: 4, maker_price: 55, taker_price: 55 }]);
        expect(await balances(buyer.id)).toEqual({ available: 780, locked: 0 });
        expect(await balances(seller.id)).toEqual({ available: 220, locked: 0 });
        expect(await cashRows(buyer.id)).toEqual([
            { amount: 1000, account: "available", trxn_type: "onramp" },
            { amount: -240, account: "available", trxn_type: "lock" },
            { amount: 240, account: "locked", trxn_type: "lock" },
            { amount: -220, account: "locked", trxn_type: "trade" },
            { amount: -20, account: "locked", trxn_type: "refund" },
            { amount: 20, account: "available", trxn_type: "refund" },
        ]);
    });

    test("mint: a BUY YES at 45 matches a resting BUY NO at 60 and creates contracts at the maker's price", async () => {
        const market = await createMarket();
        const noBuyer = await createUser({ name: "no-buyer", funds: 1000 });
        const yesBuyer = await createUser({ name: "yes-buyer", funds: 1000 });

        const noBid = await placeOrder(noBuyer, buy("no", 60, 5, market.id));
        expect(noBid.body.order.order_status).toBe("open");

        // 45 + 60 >= 100, so they cross. The maker's price wins:
        // NO pays 60, YES pays 100 - 60 = 40, and YES gets 5¢ back per contract.
        const yesBid = await placeOrder(yesBuyer, buy("yes", 45, 5, market.id));
        expect(yesBid.status).toBe(201);
        expect(yesBid.body.order.order_status).toBe("filled");

        expect(await fillRows()).toEqual([
            { maker_order_id: noBid.body.order.id, taker_order_id: yesBid.body.order.id, quantity: 5, maker_price: 60, taker_price: 40 },
        ]);
        expect(await getOrderRow(noBid.body.order.id)).toMatchObject({ order_status: "filled", remaining_quantity: 0 });

        expect(await balances(noBuyer.id)).toEqual({ available: 700, locked: 0 });
        expect((await holdings(noBuyer.id, market.id)).no).toEqual({ available: 5, locked: 0 });
        expect(await balances(yesBuyer.id)).toEqual({ available: 800, locked: 0 });
        expect((await holdings(yesBuyer.id, market.id)).yes).toEqual({ available: 5, locked: 0 });
        expect((await getMarketRow(market.id)).total_issued).toBe(5);

        // the maker's trade row must match the money that left their locked balance (5 x 60)
        const makerTrades = (await cashRows(noBuyer.id)).filter((r) => r.trxn_type === "trade");
        expect(makerTrades).toEqual([{ amount: -300, account: "locked", trxn_type: "trade" }]);
    });

    test("partial fill: the taker fills what it can and the rest rests in the book", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 5, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });

        const ask = await placeOrder(seller, sell("yes", 50, 5, market.id));
        const bid = await placeOrder(buyer, buy("yes", 50, 8, market.id));

        expect(bid.body.order).toMatchObject({ order_status: "partially_filled", quantity: 8, remaining_quantity: 3 });
        expect(await getOrderRow(ask.body.order.id)).toMatchObject({ order_status: "filled", remaining_quantity: 0 });
        // 8 x 50 locked, 5 x 50 spent; the remaining 3 x 50 stays locked for the resting part
        expect(await balances(buyer.id)).toEqual({ available: 600, locked: 150 });
        expect((await holdings(buyer.id, market.id)).yes).toEqual({ available: 5, locked: 0 });
        expect(await balances(seller.id)).toEqual({ available: 250, locked: 0 });
    });

    test("partial fill of the maker: a small BUY leaves the resting SELL partially filled", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 10, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });

        const ask = await placeOrder(seller, sell("yes", 50, 10, market.id));
        const bid = await placeOrder(buyer, buy("yes", 50, 4, market.id));

        expect(bid.body.order.order_status).toBe("filled");
        expect(await getOrderRow(ask.body.order.id)).toMatchObject({ order_status: "partially_filled", remaining_quantity: 6 });
        expect((await holdings(seller.id, market.id)).yes).toEqual({ available: 0, locked: 6 });
        expect(await balances(seller.id)).toEqual({ available: 200, locked: 0 });
        expect(await balances(buyer.id)).toEqual({ available: 800, locked: 0 });
    });

    test("best price first, then oldest first", async () => {
        const market = await createMarket();
        const s1 = await createHolder(market.id, 1, { name: "s1" });
        const s2 = await createHolder(market.id, 1, { name: "s2" });
        const s3 = await createHolder(market.id, 1, { name: "s3" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });

        const expensive = await placeOrder(s1, sell("yes", 52, 1, market.id));
        const older = await placeOrder(s2, sell("yes", 50, 1, market.id));
        const newer = await placeOrder(s3, sell("yes", 50, 1, market.id));

        await placeOrder(buyer, buy("yes", 55, 2, market.id));

        expect((await fillRows()).map((f) => f.maker_order_id)).toEqual([older.body.order.id, newer.body.order.id]);
        expect(await getOrderRow(expensive.body.order.id)).toMatchObject({ order_status: "open", remaining_quantity: 1 });
        // paid 2 x 50, refunded 2 x 5
        expect(await balances(buyer.id)).toEqual({ available: 900, locked: 0 });
    });

    test("a BUY takes the cheaper of a SELL on its side and a BUY on the other side", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 1, { name: "seller" });
        const noBuyer = await createUser({ name: "no-buyer", funds: 1000 });
        const buyer = await createUser({ name: "buyer", funds: 1000 });

        const ask = await placeOrder(seller, sell("yes", 50, 1, market.id)); // YES costs 50
        const noBid = await placeOrder(noBuyer, buy("no", 52, 1, market.id)); // YES costs 100 - 52 = 48

        const bid = await placeOrder(buyer, buy("yes", 55, 2, market.id));

        expect(bid.body.order.order_status).toBe("filled");
        expect(await fillRows()).toEqual([
            { maker_order_id: noBid.body.order.id, taker_order_id: bid.body.order.id, quantity: 1, maker_price: 52, taker_price: 48 },
            { maker_order_id: ask.body.order.id, taker_order_id: bid.body.order.id, quantity: 1, maker_price: 50, taker_price: 50 },
        ]);
        // paid 48 + 50, refunded 7 + 5
        expect(await balances(buyer.id)).toEqual({ available: 902, locked: 0 });
        expect(await balances(noBuyer.id)).toEqual({ available: 948, locked: 0 });
        expect(await balances(seller.id)).toEqual({ available: 50, locked: 0 });
        // 1 pair from the split, 1 pair from the mint
        expect((await getMarketRow(market.id)).total_issued).toBe(2);
    });

    test("self-trade: orders skip the same user's resting orders on both sides", async () => {
        const market = await createMarket();
        const alice = await createHolder(market.id, 2, { name: "alice", extraFunds: 1000 });
        const bob = await createHolder(market.id, 1, { name: "bob" });

        const aliceAsk = await placeOrder(alice, sell("yes", 50, 2, market.id));
        const bobAsk = await placeOrder(bob, sell("yes", 55, 1, market.id));

        // alice's own ask at 50 is cheaper, but she skips it and buys bob's at 55
        const firstBid = await placeOrder(alice, buy("yes", 60, 1, market.id));
        expect(firstBid.body.order.order_status).toBe("filled");
        expect((await fillRows()).map((f) => f.maker_order_id)).toEqual([bobAsk.body.order.id]);

        // only her own ask is left, so this BUY rests instead of trading with herself
        const secondBid = await placeOrder(alice, buy("yes", 60, 1, market.id));
        expect(secondBid.body.order).toMatchObject({ order_status: "open", remaining_quantity: 1 });

        // a SELL also skips her own resting BUY
        const lateAsk = await placeOrder(alice, sell("yes", 50, 1, market.id));
        expect(lateAsk.body.order).toMatchObject({ order_status: "open", remaining_quantity: 1 });

        expect(await fillRows()).toHaveLength(1);
        expect(await getOrderRow(aliceAsk.body.order.id)).toMatchObject({ order_status: "open", remaining_quantity: 2 });
        expect(await balances(alice.id)).toEqual({ available: 885, locked: 60 });
    });

    test("SELL into resting BUYs: fills the best bids first, each at that maker's price", async () => {
        const market = await createMarket();
        const b1 = await createUser({ name: "b1", funds: 1000 });
        const b2 = await createUser({ name: "b2", funds: 1000 });
        const b3 = await createUser({ name: "b3", funds: 1000 });
        const seller = await createHolder(market.id, 8, { name: "seller" });

        const bid60 = await placeOrder(b1, buy("yes", 60, 5, market.id));
        const bid55 = await placeOrder(b2, buy("yes", 55, 5, market.id));
        const bid45 = await placeOrder(b3, buy("yes", 45, 5, market.id)); // below the seller's limit

        const ask = await placeOrder(seller, sell("yes", 50, 8, market.id));

        expect(ask.body.order).toMatchObject({ order_status: "filled", remaining_quantity: 0 });
        expect(await fillRows()).toEqual([
            { maker_order_id: bid60.body.order.id, taker_order_id: ask.body.order.id, quantity: 5, maker_price: 60, taker_price: 60 },
            { maker_order_id: bid55.body.order.id, taker_order_id: ask.body.order.id, quantity: 3, maker_price: 55, taker_price: 55 },
        ]);
        // 5 x 60 + 3 x 55: the seller gets more than their 50 limit
        expect(await balances(seller.id)).toEqual({ available: 465, locked: 0 });
        expect(await holdings(seller.id, market.id)).toEqual({
            yes: { available: 0, locked: 0 },
            no: { available: 8, locked: 0 },
        });

        expect(await getOrderRow(bid60.body.order.id)).toMatchObject({ order_status: "filled", remaining_quantity: 0 });
        expect(await balances(b1.id)).toEqual({ available: 700, locked: 0 });
        expect(await getOrderRow(bid55.body.order.id)).toMatchObject({ order_status: "partially_filled", remaining_quantity: 2 });
        expect(await balances(b2.id)).toEqual({ available: 725, locked: 110 });
        expect((await holdings(b2.id, market.id)).yes).toEqual({ available: 3, locked: 0 });
        expect(await getOrderRow(bid45.body.order.id)).toMatchObject({ order_status: "open", remaining_quantity: 5 });
    });

    test("a SELL with no buyers rests and locks the contracts", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 5, { name: "seller" });

        const ask = await placeOrder(seller, sell("yes", 70, 3, market.id));

        expect(ask.body.order).toMatchObject({ order_status: "open", remaining_quantity: 3 });
        expect((await holdings(seller.id, market.id)).yes).toEqual({ available: 2, locked: 3 });
        expect(await balances(seller.id)).toEqual({ available: 0, locked: 0 });
    });
});

describe("order errors", () => {
    const countOrders = async () => Number((await pool.query("SELECT COUNT(*) FROM orders")).rows[0].count);

    test("BUY without enough money → 400 and nothing is written", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 100 });

        const res = await placeOrder(user, buy("yes", 40, 3, market.id)); // needs 120

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: "Insufficient balance" });
        expect(await balances(user.id)).toEqual({ available: 100, locked: 0 });
        expect(await countOrders()).toBe(0);
    });

    test("SELL without enough contracts → 400", async () => {
        const market = await createMarket();
        const noContracts = await createUser({ funds: 1000 });
        const holder = await createHolder(market.id, 2);

        expect((await placeOrder(noContracts, sell("yes", 50, 1, market.id))).status).toBe(400);
        expect((await placeOrder(holder, sell("no", 50, 3, market.id))).status).toBe(400);

        // contracts already locked in an open SELL can't be sold again
        expect((await placeOrder(holder, sell("yes", 50, 2, market.id))).status).toBe(201);
        const again = await placeOrder(holder, sell("yes", 50, 1, market.id));
        expect(again.status).toBe(400);
        expect(again.body).toEqual({ error: "Insufficient contract" });
        expect((await holdings(holder.id, market.id)).yes).toEqual({ available: 0, locked: 2 });
    });

    test("expired market → 400 'Market has expired' for BUY and SELL", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 2);
        await expireMarket(market.id);

        for (const order of [buy("yes", 50, 1, market.id), sell("yes", 50, 1, market.id)]) {
            const res = await placeOrder(holder, order);
            expect(res.status).toBe(400);
            expect(res.body).toEqual({ error: "Market has expired" });
        }
        expect(await countOrders()).toBe(0);
    });

    test("resolved market → 400", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        expect((await resolveMarket(market.id, "yes")).status).toBe(200);

        const res = await placeOrder(user, buy("yes", 50, 1, market.id));
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: "Market has resolved" });
        expect(await balances(user.id)).toEqual({ available: 1000, locked: 0 });
    });

    test("unknown market → 404", async () => {
        const user = await createUser({ funds: 1000 });
        const res = await placeOrder(user, buy("yes", 50, 1, 999));
        expect(res.status).toBe(404);
    });

    const valid = { market_id: 1, side: "yes", order_type: "buy", price: 50, quantity: 1 };
    test.each([
        ["price 0", { price: 0 }],
        ["price 100", { price: 100 }],
        ["price 50.5", { price: 50.5 }],
        ["price as text", { price: "50" }],
        ["quantity 0", { quantity: 0 }],
        ["negative quantity", { quantity: -1 }],
        ["fractional quantity", { quantity: 1.5 }],
        ["unknown side", { side: "maybe" }],
        ["unknown order_type", { order_type: "hold" }],
        ["missing market_id", { market_id: undefined }],
    ])("rejects %s with 400", async (_label, patch) => {
        const user = await createUser({ funds: 1000 });
        const res = await placeOrder(user, { ...valid, ...patch });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Validation failed");
        expect(res.body.details.length).toBeGreaterThan(0);
    });

    test("malformed JSON → 400", async () => {
        const user = await createUser();
        const res = await api("POST", "/api/v1/orders", { token: user.token, body: "{not json" });
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: "Invalid input" });
    });

    test("requires auth", async () => {
        const res = await api("POST", "/api/v1/orders", { body: valid });
        expect(res.status).toBe(401);
    });

    test("expected 4xx errors are not logged as server errors", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 10 });
        const errorLog = spyOn(console, "error").mockImplementation(() => { });
        try {
            const res = await placeOrder(user, buy("yes", 50, 1, market.id));
            expect(res.status).toBe(400);
            expect(errorLog).not.toHaveBeenCalled();
        } finally {
            errorLog.mockRestore();
        }
    });
});

describe("GET /api/v1/orders (my orders)", () => {
    test("requires auth", async () => {
        const res = await api("GET", "/api/v1/orders");
        expect(res.status).toBe(401);
    });

    test("returns only my orders, newest first, with the market title", async () => {
        const market = await createMarket();
        const alice = await createUser({ name: "alice", funds: 1000 });
        const bob = await createUser({ name: "bob", funds: 1000 });

        const first = await placeOrder(alice, buy("yes", 40, 1, market.id));
        const second = await placeOrder(alice, buy("no", 30, 2, market.id));
        await placeOrder(bob, buy("yes", 41, 1, market.id));

        const res = await api("GET", "/api/v1/orders", { token: alice.token });

        expect(res.status).toBe(200);
        expect(res.body.orders.map((o) => o.id)).toEqual([second.body.order.id, first.body.order.id]);
        expect(res.body.orders[0]).toMatchObject({
            market_id: market.id,
            market_title: market.title,
            side: "no",
            order_type: "buy",
            price: 30,
            quantity: 2,
            remaining_quantity: 2,
            order_status: "open",
        });
    });

    test("filters by market_id and status (one status or a comma-separated list)", async () => {
        const m1 = await createMarket({ title: "Market number one?" });
        const m2 = await createMarket({ title: "Market number two?" });
        const seller = await createHolder(m1.id, 1, { name: "seller" });
        const alice = await createUser({ name: "alice", funds: 1000 });

        await placeOrder(seller, sell("yes", 50, 1, m1.id));
        const filled = (await placeOrder(alice, buy("yes", 50, 1, m1.id))).body.order;
        const openM1 = (await placeOrder(alice, buy("yes", 30, 1, m1.id))).body.order;
        const openM2 = (await placeOrder(alice, buy("yes", 30, 1, m2.id))).body.order;
        expect(filled.order_status).toBe("filled");

        const ids = async (query) => {
            const res = await api("GET", `/api/v1/orders?${query}`, { token: alice.token });
            expect(res.status).toBe(200);
            return res.body.orders.map((o) => o.id);
        };

        expect(await ids(`market_id=${m1.id}`)).toEqual([openM1.id, filled.id]);
        expect(await ids("status=open")).toEqual([openM2.id, openM1.id]);
        expect(await ids("status=filled")).toEqual([filled.id]);
        expect(await ids(`market_id=${m1.id}&status=open,partially_filled`)).toEqual([openM1.id]);
        expect(await ids("limit=1")).toEqual([openM2.id]);
    });

    test.each(["market_id=abc", "market_id=0", "status=done", "status=", "limit=0", "limit=1000"])(
        "rejects ?%s with 400",
        async (query) => {
            const user = await createUser();
            const res = await api("GET", `/api/v1/orders?${query}`, { token: user.token });
            expect(res.status).toBe(400);
            expect(res.body.error).toBe("Validation failed");
        }
    );
});

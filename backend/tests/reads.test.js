import { describe, expect, test } from "bun:test";
import { checkInvariants } from "../src/db/invariants.js";
import {
    api,
    cancelOrder,
    createHolder,
    createMarket,
    createUser,
    expireMarket,
    merge,
    placeOrder,
    pool,
    resetDatabase,
    resolveMarket,
    useTestApp,
} from "./helpers.js";

useTestApp();

const buy = (side, price, quantity, market_id) => ({ market_id, side, order_type: "buy", price, quantity });
const sell = (side, price, quantity, market_id) => ({ market_id, side, order_type: "sell", price, quantity });

describe("GET /api/v1/markets/:id", () => {
    test("returns the market with status, best prices, last YES price and volume", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 5, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        const noBidder = await createUser({ name: "no-bidder", funds: 1000 });
        const yesBidder = await createUser({ name: "yes-bidder", funds: 1000 });

        await placeOrder(seller, sell("yes", 60, 3, market.id));
        await placeOrder(buyer, buy("yes", 60, 1, market.id)); // trades 1 at 60
        await placeOrder(noBidder, buy("no", 45, 1, market.id)); // a YES at 100 - 45 = 55, via mint
        await placeOrder(yesBidder, buy("yes", 30, 1, market.id));

        const res = await api("GET", `/api/v1/markets/${market.id}`);

        expect(res.status).toBe(200);
        expect(res.body.market).toMatchObject({
            id: market.id,
            title: market.title,
            status: "open",
            total_issued: 5,
            best_buy_yes: 55, // cheaper than the SELL YES at 60
            best_buy_no: 70, // 100 - the best YES bid (30); nobody sells NO
            best_sell_yes: 30,
            best_sell_no: 45,
            last_yes_price: 60,
            volume: 1,
            trade_count: 1,
        });
    });

    test("a NO trade at 35 is a last YES price of 65", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 2, { name: "holder" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        await placeOrder(holder, sell("no", 35, 1, market.id));
        await placeOrder(buyer, buy("no", 35, 1, market.id));

        const res = await api("GET", `/api/v1/markets/${market.id}`);
        expect(res.body.market.last_yes_price).toBe(65);
    });

    test("an empty market has null prices and zero volume", async () => {
        const market = await createMarket();
        const res = await api("GET", `/api/v1/markets/${market.id}`);
        expect(res.body.market).toMatchObject({
            best_buy_yes: null,
            best_buy_no: null,
            best_sell_yes: null,
            best_sell_no: null,
            last_yes_price: null,
            volume: 0,
        });
    });

    test("unknown market → 404, bad id → 400", async () => {
        expect((await api("GET", "/api/v1/markets/999")).status).toBe(404);
        expect((await api("GET", "/api/v1/markets/abc")).status).toBe(400);
    });
});

describe("GET /api/v1/markets (list)", () => {
    test("each market has a status, and ?status= filters by it", async () => {
        const open = await createMarket({ title: "Still open market?" });
        const expired = await createMarket({ title: "Already expired market?" });
        const resolved = await createMarket({ title: "Already resolved market?" });
        await expireMarket(expired.id);
        await resolveMarket(resolved.id, "yes");

        const all = await api("GET", "/api/v1/markets");
        expect(all.status).toBe(200);
        expect(all.body.markets.map((m) => [m.id, m.status])).toEqual([
            [resolved.id, "resolved"],
            [expired.id, "expired"],
            [open.id, "open"],
        ]);
        expect(all.body.markets[0]).toHaveProperty("best_buy_yes");
        expect(all.body.markets[0]).toHaveProperty("volume");

        for (const [status, market] of [["open", open], ["expired", expired], ["resolved", resolved]]) {
            const res = await api("GET", `/api/v1/markets?status=${status}`);
            expect(res.body.markets.map((m) => m.id)).toEqual([market.id]);
        }
    });

    test("?category= shows only markets carrying that category", async () => {
        const admin = await createUser({ role: "admin" });
        const btc = await createMarket({ title: "Bitcoin above $50k at year end?", categories: ["crypto", "finance"], admin });
        const rain = await createMarket({ title: "Rain in Mumbai tomorrow?", categories: ["weather"], admin });
        const gold = await createMarket({ title: "Gold above $4,000 at year end?", categories: ["commodities", "finance"], admin });

        const ids = async (query) => (await api("GET", `/api/v1/markets?${query}`)).body.markets.map((m) => m.id);
        expect(await ids("category=crypto")).toEqual([btc.id]);
        expect(await ids("category=finance")).toEqual([gold.id, btc.id]);
        expect(await ids("category=weather")).toEqual([rain.id]);
        expect(await ids("category=sports")).toEqual([]);
        expect((await api("GET", "/api/v1/markets")).body.markets[0].categories).toEqual(["commodities", "finance"]);
    });

    test("?sort=trending puts the most traded markets of the last 7 days first", async () => {
        const admin = await createUser({ role: "admin" });
        const busy = await createMarket({ title: "Busy market question?", admin });
        const quiet = await createMarket({ title: "Quiet market question?", admin });
        const seller = await createHolder(busy.id, 5, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        await placeOrder(seller, sell("yes", 50, 5, busy.id));
        await placeOrder(buyer, buy("yes", 50, 5, busy.id));

        const newest = (await api("GET", "/api/v1/markets")).body.markets;
        const trending = (await api("GET", "/api/v1/markets?sort=trending")).body.markets;
        expect(newest.map((m) => m.id)).toEqual([quiet.id, busy.id]);
        expect(trending.map((m) => [m.id, m.recent_volume])).toEqual([[busy.id, 5], [quiet.id, 0]]);
    });

    test.each(["status=closed", "category=gossip", "sort=popular"])("rejects ?%s with 400", async (query) => {
        expect((await api("GET", `/api/v1/markets?${query}`)).status).toBe(400);
    });
});

describe("GET /api/v1/markets/categories", () => {
    test("lists every category with its label and how many markets are open in it", async () => {
        const admin = await createUser({ role: "admin" });
        await createMarket({ title: "Bitcoin above $50k at year end?", categories: ["crypto", "finance"], admin });
        await createMarket({ title: "Gold above $4,000 at year end?", categories: ["commodities", "finance"], admin });
        const closed = await createMarket({ title: "An expired finance question?", categories: ["finance"], admin });
        await expireMarket(closed.id);

        const res = await api("GET", "/api/v1/markets/categories");

        expect(res.status).toBe(200);
        expect(res.body.categories).toHaveLength(12);
        const bySlug = Object.fromEntries(res.body.categories.map((c) => [c.slug, c]));
        expect(bySlug.finance).toEqual({ slug: "finance", label: "Finance", open_markets: 2 });
        expect(bySlug.crypto.open_markets).toBe(1);
        expect(bySlug["tech-science"]).toEqual({ slug: "tech-science", label: "Tech & Science", open_markets: 0 });
    });
});

describe("GET /api/v1/markets/:id/orderbook", () => {
    test("sums resting quantity per price level, best first, ignoring filled and cancelled orders", async () => {
        const market = await createMarket();
        const s1 = await createHolder(market.id, 10, { name: "s1" });
        const s2 = await createHolder(market.id, 10, { name: "s2" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        const b1 = await createUser({ name: "b1", funds: 1000 });
        const b2 = await createUser({ name: "b2", funds: 1000 });
        const b3 = await createUser({ name: "b3", funds: 1000 });

        // a filled pair: neither order should show up
        await placeOrder(s2, sell("no", 70, 1, market.id));
        await placeOrder(buyer, buy("no", 70, 1, market.id));

        await placeOrder(s1, sell("yes", 60, 2, market.id));
        await placeOrder(s2, sell("yes", 60, 3, market.id));
        await placeOrder(s1, sell("yes", 65, 1, market.id));
        await placeOrder(b1, buy("yes", 40, 4, market.id));
        await placeOrder(b2, buy("yes", 42, 1, market.id));
        await placeOrder(b3, buy("no", 38, 2, market.id));
        // a cancelled order: should not show up either
        const gone = await placeOrder(b1, buy("yes", 41, 1, market.id));
        await cancelOrder(b1, gone.body.order.id);

        const res = await api("GET", `/api/v1/markets/${market.id}/orderbook`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            market_id: market.id,
            yes: {
                bids: [
                    { price: 42, quantity: 1, orders: 1 },
                    { price: 40, quantity: 4, orders: 1 },
                ],
                asks: [
                    { price: 60, quantity: 5, orders: 2 },
                    { price: 65, quantity: 1, orders: 1 },
                ],
            },
            no: {
                bids: [{ price: 38, quantity: 2, orders: 1 }],
                asks: [],
            },
            best: {
                buy_yes: 60, // the SELL YES at 60 beats 100 - 38 = 62
                buy_no: 58, // nobody sells NO, so 100 - the best YES bid (42)
                sell_yes: 42,
                sell_no: 38,
            },
        });
    });

    test("an empty book has empty levels and null best prices", async () => {
        const market = await createMarket();
        const res = await api("GET", `/api/v1/markets/${market.id}/orderbook`);
        expect(res.body).toEqual({
            market_id: market.id,
            yes: { bids: [], asks: [] },
            no: { bids: [], asks: [] },
            best: { buy_yes: null, buy_no: null, sell_yes: null, sell_no: null },
        });
    });

    test("unknown market → 404", async () => {
        expect((await api("GET", "/api/v1/markets/999/orderbook")).status).toBe(404);
    });
});

describe("GET /api/v1/markets/:id/trades", () => {
    test("lists fills newest first, with the YES price for every kind of trade", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 5, { name: "holder" });
        const [a, b, c, d] = await Promise.all(
            ["a", "b", "c", "d"].map((name) => createUser({ name, funds: 1000 }))
        );

        // 1. transfer: BUY YES takes a SELL YES at 60
        await placeOrder(holder, sell("yes", 60, 1, market.id));
        await placeOrder(a, buy("yes", 60, 1, market.id));
        // 2. mint: BUY YES at 58 meets a resting BUY NO at 45, so YES pays 55
        await placeOrder(b, buy("no", 45, 1, market.id));
        await placeOrder(c, buy("yes", 58, 1, market.id));
        // 3. SELL NO into a resting BUY NO at 33: a NO price of 33 is a YES price of 67
        await placeOrder(d, buy("no", 33, 1, market.id));
        await placeOrder(holder, sell("no", 30, 1, market.id));

        const res = await api("GET", `/api/v1/markets/${market.id}/trades`);

        expect(res.status).toBe(200);
        expect(res.body.trades.map(({ yes_price, no_price, quantity, taker_side, taker_order_type }) =>
            ({ yes_price, no_price, quantity, taker_side, taker_order_type }))).toEqual([
            { yes_price: 67, no_price: 33, quantity: 1, taker_side: "no", taker_order_type: "sell" },
            { yes_price: 55, no_price: 45, quantity: 1, taker_side: "yes", taker_order_type: "buy" },
            { yes_price: 60, no_price: 40, quantity: 1, taker_side: "yes", taker_order_type: "buy" },
        ]);

        const limited = await api("GET", `/api/v1/markets/${market.id}/trades?limit=2`);
        expect(limited.body.trades.map((t) => t.yes_price)).toEqual([67, 55]);
    });

    test("unknown market → 404, bad limit → 400", async () => {
        expect((await api("GET", "/api/v1/markets/999/trades")).status).toBe(404);
        const market = await createMarket();
        expect((await api("GET", `/api/v1/markets/${market.id}/trades?limit=0`)).status).toBe(400);
    });
});

describe("GET /api/v1/user/fills", () => {
    test("shows my side of each fill: role, my order's side, and the price I traded at", async () => {
        const market = await createMarket();
        const noBuyer = await createUser({ name: "no-buyer", funds: 1000 });
        const yesBuyer = await createUser({ name: "yes-buyer", funds: 1000 });
        const bystander = await createUser({ name: "bystander" });
        await placeOrder(noBuyer, buy("no", 60, 2, market.id));
        await placeOrder(yesBuyer, buy("yes", 45, 2, market.id)); // mint: NO pays 60, YES pays 40

        const fillsOf = async (user, query = "") =>
            (await api("GET", `/api/v1/user/fills${query}`, { token: user.token })).body.fills;

        expect(await fillsOf(noBuyer)).toMatchObject([
            { market_id: market.id, market_title: market.title, role: "maker", side: "no", order_type: "buy", price: 60, quantity: 2 },
        ]);
        expect(await fillsOf(yesBuyer)).toMatchObject([
            { market_id: market.id, role: "taker", side: "yes", order_type: "buy", price: 40, quantity: 2 },
        ]);
        expect(await fillsOf(bystander)).toEqual([]);
        expect(await fillsOf(noBuyer, "?market_id=999")).toEqual([]);
    });

    test("requires auth", async () => {
        expect((await api("GET", "/api/v1/user/fills")).status).toBe(401);
    });
});

describe("GET /api/v1/user/portfolio", () => {
    const portfolioOf = async (user) => (await api("GET", "/api/v1/user/portfolio", { token: user.token })).body;

    test("lists my positions with available and locked quantities and market status", async () => {
        const market = await createMarket();
        const alice = await createHolder(market.id, 3, { name: "alice", extraFunds: 50 });
        await placeOrder(alice, sell("yes", 70, 1, market.id));

        const body = await portfolioOf(alice);

        expect(body.balances).toEqual({ available: 50, locked: 0, total: 50 });
        expect(body.positions).toMatchObject([
            { market_id: market.id, market_title: market.title, side: "no", available_qty: 3, locked_qty: 0, quantity: 3, market_status: "open", resolution: null, payout: null },
            { market_id: market.id, side: "yes", available_qty: 2, locked_qty: 1, quantity: 3, market_status: "open", payout: null },
        ]);
    });

    test("after resolution, shows the payout on the winning side and 0 on the losing side", async () => {
        const market = await createMarket();
        const alice = await createHolder(market.id, 2, { name: "alice" });
        await resolveMarket(market.id, "yes");

        const body = await portfolioOf(alice);

        expect(body.balances).toEqual({ available: 200, locked: 0, total: 200 });
        expect(body.positions).toMatchObject([
            { side: "no", quantity: 2, market_status: "resolved", resolution: "yes", payout: 0 },
            { side: "yes", quantity: 2, market_status: "resolved", resolution: "yes", payout: 200 },
        ]);
    });

    test("hides positions that are back to zero", async () => {
        const market = await createMarket();
        const alice = await createHolder(market.id, 1, { name: "alice" });
        await merge(alice, market.id, 1);

        expect((await portfolioOf(alice)).positions).toEqual([]);
    });

    test("requires auth", async () => {
        expect((await api("GET", "/api/v1/user/portfolio")).status).toBe(401);
    });
});

describe("GET /api/v1/admin/reconcile", () => {
    test("an admin sees every check passing after real trading", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 3);
        const buyer = await createUser({ funds: 1000 });
        await placeOrder(holder, sell("yes", 55, 2, market.id));
        await placeOrder(buyer, buy("yes", 60, 3, market.id));
        const admin = await createUser({ role: "admin" });

        const res = await api("GET", "/api/v1/admin/reconcile", { token: admin.token });

        expect(res.status).toBe(200);
        expect(res.body.ok).toBe(true);
        expect(res.body.checks).toHaveLength(6);
        expect(res.body.checks.every((c) => c.ok && c.violations.length === 0)).toBe(true);
    });

    test("reports a broken invariant as a failed check, still with 200", async () => {
        const user = await createUser({ funds: 100 });
        const admin = await createUser({ role: "admin" });
        await pool.query("UPDATE users SET available_balance = available_balance + 5 WHERE id = $1", [user.id]);

        const res = await api("GET", "/api/v1/admin/reconcile", { token: admin.token });

        expect(res.status).toBe(200);
        expect(res.body.ok).toBe(false);
        expect(res.body.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(["ledger_matches_balances", "money_is_conserved"]);
        expect((await checkInvariants()).some((c) => !c.ok)).toBe(true);
        await resetDatabase(); // leave a clean database for the after-each check
    });

    test("normal users get 403, anonymous 401", async () => {
        const user = await createUser();
        expect((await api("GET", "/api/v1/admin/reconcile", { token: user.token })).status).toBe(403);
        expect((await api("GET", "/api/v1/admin/reconcile")).status).toBe(401);
    });
});

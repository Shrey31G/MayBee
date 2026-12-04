// Requests that arrive at the same moment. The market row lock makes them run
// one at a time, so exactly one wins each race and the invariants (checked
// after every test) still hold.
import { describe, expect, test } from "bun:test";
import {
    cancelOrder,
    createHolder,
    createMarket,
    createUser,
    fillRows,
    getOrderRow,
    holdings,
    placeOrder,
    pool,
    resolveMarket,
    useTestApp,
} from "./helpers.js";

useTestApp();

const buy = (side, price, quantity, market_id) => ({ market_id, side, order_type: "buy", price, quantity });
const sell = (side, price, quantity, market_id) => ({ market_id, side, order_type: "sell", price, quantity });

describe("races", () => {
    test("two BUYs at the same time against one SELL of 1: exactly one fills", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 1, { name: "seller" });
        const b1 = await createUser({ name: "b1", funds: 1000 });
        const b2 = await createUser({ name: "b2", funds: 1000 });
        const ask = await placeOrder(seller, sell("yes", 50, 1, market.id));

        const [r1, r2] = await Promise.all([
            placeOrder(b1, buy("yes", 50, 1, market.id)),
            placeOrder(b2, buy("yes", 50, 1, market.id)),
        ]);

        expect([r1.status, r2.status]).toEqual([201, 201]);
        expect([r1.body.order.order_status, r2.body.order.order_status].sort()).toEqual(["filled", "open"]);
        expect(await fillRows()).toHaveLength(1);
        expect(await getOrderRow(ask.body.order.id)).toMatchObject({ order_status: "filled", remaining_quantity: 0 });

        const winner = r1.body.order.order_status === "filled" ? b1 : b2;
        expect((await holdings(winner.id, market.id)).yes).toEqual({ available: 1, locked: 0 });
    });

    test("a cancel racing a fill on the same order: exactly one of them wins", async () => {
        const market = await createMarket();
        const seller = await createHolder(market.id, 1, { name: "seller" });
        const buyer = await createUser({ name: "buyer", funds: 1000 });
        const ask = await placeOrder(seller, sell("yes", 50, 1, market.id));

        const [cancel, bid] = await Promise.all([
            cancelOrder(seller, ask.body.order.id),
            placeOrder(buyer, buy("yes", 50, 1, market.id)),
        ]);

        expect(bid.status).toBe(201);
        if (cancel.status === 200) {
            // the cancel got the lock first: nothing left to buy, so the BUY rests
            expect(bid.body.order.order_status).toBe("open");
            expect(await fillRows()).toHaveLength(0);
            expect((await holdings(seller.id, market.id)).yes).toEqual({ available: 1, locked: 0 });
        } else {
            // the BUY got there first: the order is already filled, so the cancel is refused
            expect(cancel.status).toBe(400);
            expect(bid.body.order.order_status).toBe("filled");
            expect(await fillRows()).toHaveLength(1);
        }
    });

    test("resolve racing new orders: each order lands before (and is cancelled or filled) or is refused", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 3, { name: "holder" });
        const b1 = await createUser({ name: "b1", funds: 1000 });
        const b2 = await createUser({ name: "b2", funds: 1000 });

        const [resolved, ...orders] = await Promise.all([
            resolveMarket(market.id, "yes"),
            placeOrder(b1, buy("yes", 50, 1, market.id)),
            placeOrder(b2, buy("no", 50, 1, market.id)),
            placeOrder(holder, sell("yes", 50, 1, market.id)),
        ]);

        expect(resolved.status).toBe(200);
        for (const res of orders) {
            if (res.status !== 201) {
                expect(res.status).toBe(400);
                expect(res.body).toEqual({ error: "Market has resolved" });
            }
        }
        // whatever got in before the resolve was cancelled by it
        const { rows } = await pool.query(
            "SELECT COUNT(*)::int AS open FROM orders WHERE market_id = $1 AND order_status IN ('open', 'partially_filled')",
            [market.id]
        );
        expect(rows[0].open).toBe(0);
    });

    test("crossed orders on two markets at once both succeed (deadlock is retried)", async () => {
        // u1 rests a SELL on market A, u2 rests a SELL on market B. Then u2 buys
        // on A while u1 buys on B. Each transaction locks its taker's user row
        // first and the maker's second, so the two lock u1 and u2 in opposite
        // order: Postgres kills one with a deadlock error, and we retry it.
        const marketA = await createMarket({ title: "Crossed market A?" });
        const marketB = await createMarket({ title: "Crossed market B?" });
        const u1 = await createHolder(marketA.id, 1, { name: "u1", extraFunds: 1000 });
        const u2 = await createHolder(marketB.id, 1, { name: "u2", extraFunds: 1000 });
        await placeOrder(u1, sell("yes", 50, 1, marketA.id));
        await placeOrder(u2, sell("yes", 50, 1, marketB.id));

        const [onA, onB] = await Promise.all([
            placeOrder(u2, buy("yes", 50, 1, marketA.id)),
            placeOrder(u1, buy("yes", 50, 1, marketB.id)),
        ]);

        expect([onA.status, onB.status]).toEqual([201, 201]);
        expect([onA.body.order.order_status, onB.body.order.order_status]).toEqual(["filled", "filled"]);
    });

    test("many orders at once on one market keep every invariant", async () => {
        const market = await createMarket();
        const traders = [];
        for (const name of ["t1", "t2", "t3", "t4", "t5"]) {
            traders.push(await createHolder(market.id, 10, { name, extraFunds: 2000 }));
        }

        // a fixed pseudo-random sequence, so a failure can be replayed
        let seed = 42;
        const rand = (n) => {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            return seed % n;
        };
        const orders = Array.from({ length: 16 }, () => ({
            trader: traders[rand(traders.length)],
            order: {
                market_id: market.id,
                side: rand(2) ? "yes" : "no",
                order_type: rand(2) ? "buy" : "sell",
                price: 40 + rand(21),
                quantity: 1 + rand(3),
            },
        }));

        const results = await Promise.all(orders.map(({ trader, order }) => placeOrder(trader, order)));

        // never a crash (500). A refusal is either a normal "not enough" 400, or
        // a 503 "busy" for an order that queued behind the others for longer
        // than LOCK_TIMEOUT_MS (likely when every query crosses the internet)
        for (const res of results) {
            expect([201, 400, 503]).toContain(res.status);
            if (res.status === 400) expect(res.body.error).toMatch(/^Insufficient/);
        }
        expect(results.filter((r) => r.status === 201).length).toBeGreaterThan(0);
    }, 120_000);
});

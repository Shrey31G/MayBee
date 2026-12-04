// Proves the invariant checks can actually fail: each test breaks the data
// on purpose in SQL and expects exactly the right checks to report it.
import { describe, expect, test } from "bun:test";
import { checkInvariants } from "../src/db/invariants.js";
import { createHolder, createMarket, createUser, placeOrder, pool, resetDatabase, useTestApp } from "./helpers.js";

useTestApp();

const failing = async () => (await checkInvariants()).filter((r) => !r.ok).map((r) => r.name);

describe("reconcile", () => {
    test("runs every check, and all pass on a consistent database", async () => {
        const results = await checkInvariants();
        expect(results.map((r) => r.invariant)).toEqual([1, 2, 3, 4, 5, 5]);
        expect(results.every((r) => r.ok)).toBe(true);
    });

    test("catches a balance changed without a ledger row", async () => {
        const user = await createUser({ funds: 500 });
        await pool.query("UPDATE users SET available_balance = available_balance + 1 WHERE id = $1", [user.id]);

        expect(await failing()).toEqual(["ledger_matches_balances", "money_is_conserved"]);
        await resetDatabase(); // leave a clean database for the after-each check
    });

    test("catches contracts that don't match total_issued", async () => {
        const market = await createMarket();
        await createHolder(market.id, 2);
        await pool.query("UPDATE markets SET total_issued = total_issued + 1 WHERE id = $1", [market.id]);

        expect(await failing()).toEqual(["contracts_match_issued", "money_is_conserved"]);
        await resetDatabase();
    });

    test("catches a resolved market with missing payouts", async () => {
        const market = await createMarket();
        await createHolder(market.id, 2);
        await pool.query("UPDATE markets SET resolution = 'yes' WHERE id = $1", [market.id]);

        expect(await failing()).toEqual(["money_is_conserved", "payouts_match_issued"]);
        await resetDatabase();
    });

    test("catches locked money that doesn't match open BUY orders", async () => {
        const market = await createMarket();
        const user = await createUser({ funds: 1000 });
        const bid = await placeOrder(user, { market_id: market.id, side: "yes", order_type: "buy", price: 40, quantity: 2 });
        await pool.query("UPDATE orders SET remaining_quantity = 1 WHERE id = $1", [bid.body.order.id]);

        expect(await failing()).toEqual(["locked_money_matches_open_buys"]);
        await resetDatabase();
    });

    test("catches locked contracts that don't match open SELL orders", async () => {
        const market = await createMarket();
        const holder = await createHolder(market.id, 3);
        const ask = await placeOrder(holder, { market_id: market.id, side: "yes", order_type: "sell", price: 60, quantity: 2 });
        await pool.query("UPDATE orders SET remaining_quantity = 1 WHERE id = $1", [ask.body.order.id]);

        expect(await failing()).toEqual(["locked_contracts_match_open_sells"]);
        await resetDatabase();
    });
});

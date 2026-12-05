import pool from "./pool.js";

// The rules that must always hold for the money and contracts to add up.
// Each check is a query that returns the rows that BREAK the rule, so an
// empty result means the rule holds. Used by the tests after every test and
// by the admin reconcile endpoint.
const OPEN = "('open', 'partially_filled')";

const CHECKS = [
    {
        invariant: 1,
        name: "ledger_matches_balances",
        description: "For each user, the available and locked ledger rows sum to available_balance and locked_balance.",
        sql: `
            SELECT u.id AS user_id,
                   u.available_balance,
                   COALESCE(SUM(w.amount) FILTER (WHERE w.account = 'available'), 0)::bigint AS ledger_available,
                   u.locked_balance,
                   COALESCE(SUM(w.amount) FILTER (WHERE w.account = 'locked'), 0)::bigint AS ledger_locked
            FROM users u
            LEFT JOIN wallet_events w ON w.user_id = u.id
            GROUP BY u.id
            HAVING u.available_balance <> COALESCE(SUM(w.amount) FILTER (WHERE w.account = 'available'), 0)
                OR u.locked_balance <> COALESCE(SUM(w.amount) FILTER (WHERE w.account = 'locked'), 0)
            ORDER BY u.id;
        `,
    },
    {
        invariant: 2,
        name: "contracts_match_issued",
        description: "For each market, total YES held = total NO held = total_issued (held = available + locked).",
        sql: `
            SELECT m.id AS market_id,
                   m.total_issued,
                   COALESCE(SUM(s.available_qty + s.locked_qty) FILTER (WHERE s.side = 'yes'), 0)::bigint AS yes_held,
                   COALESCE(SUM(s.available_qty + s.locked_qty) FILTER (WHERE s.side = 'no'), 0)::bigint AS no_held
            FROM markets m
            LEFT JOIN stock_balance s ON s.market_id = m.id
            GROUP BY m.id
            HAVING COALESCE(SUM(s.available_qty + s.locked_qty) FILTER (WHERE s.side = 'yes'), 0) <> m.total_issued
                OR COALESCE(SUM(s.available_qty + s.locked_qty) FILTER (WHERE s.side = 'no'), 0) <> m.total_issued
            ORDER BY m.id;
        `,
    },
    {
        invariant: 3,
        name: "money_is_conserved",
        description: "All users' money plus 100 x total_issued of unresolved markets equals all onramped money.",
        sql: `
            SELECT user_money, unresolved_market_money, onramp_total
            FROM (
                SELECT
                    (SELECT COALESCE(SUM(available_balance::bigint + locked_balance), 0) FROM users) AS user_money,
                    (SELECT COALESCE(SUM(100 * total_issued::bigint), 0) FROM markets WHERE resolution IS NULL) AS unresolved_market_money,
                    (SELECT COALESCE(SUM(amount::bigint), 0) FROM wallet_events WHERE trxn_type = 'onramp') AS onramp_total
            ) totals
            WHERE user_money + unresolved_market_money <> onramp_total;
        `,
    },
    {
        invariant: 4,
        name: "payouts_match_issued",
        description: "For each resolved market, its payout rows sum to 100 x total_issued.",
        sql: `
            SELECT m.id AS market_id,
                   m.resolution,
                   m.total_issued,
                   COALESCE(SUM(w.amount), 0)::bigint AS paid_out
            FROM markets m
            LEFT JOIN wallet_events w ON w.market_id = m.id AND w.trxn_type = 'payout'
            WHERE m.resolution IS NOT NULL
            GROUP BY m.id
            HAVING COALESCE(SUM(w.amount), 0) <> 100 * m.total_issued::bigint
            ORDER BY m.id;
        `,
    },
    {
        invariant: 5,
        name: "locked_money_matches_open_buys",
        description: "Each user's locked_balance = sum of remaining_quantity x price over their open BUY orders.",
        sql: `
            SELECT u.id AS user_id,
                   u.locked_balance,
                   COALESCE(SUM(o.remaining_quantity::bigint * o.price), 0)::bigint AS open_buy_value
            FROM users u
            LEFT JOIN orders o ON o.user_id = u.id
                AND o.order_type = 'buy'
                AND o.order_status IN ${OPEN}
            GROUP BY u.id
            HAVING u.locked_balance <> COALESCE(SUM(o.remaining_quantity::bigint * o.price), 0)
            ORDER BY u.id;
        `,
    },
    {
        invariant: 5,
        name: "locked_contracts_match_open_sells",
        description: "Each user's locked_qty per market and side = sum of remaining_quantity over their open SELL orders there.",
        sql: `
            WITH open_sells AS (
                SELECT user_id, market_id, side, SUM(remaining_quantity)::bigint AS open_sell_qty
                FROM orders
                WHERE order_type = 'sell' AND order_status IN ${OPEN}
                GROUP BY user_id, market_id, side
            )
            SELECT user_id, market_id, side,
                   COALESCE(s.locked_qty, 0) AS locked_qty,
                   COALESCE(o.open_sell_qty, 0) AS open_sell_qty
            FROM stock_balance s
            FULL OUTER JOIN open_sells o USING (user_id, market_id, side)
            WHERE COALESCE(s.locked_qty, 0) <> COALESCE(o.open_sell_qty, 0)
            ORDER BY user_id, market_id, side;
        `,
    },
];

// Runs every check inside one read-only REPEATABLE READ transaction, so all
// the queries see the same snapshot even while orders are being placed.
// The whole thing is sent as one multi-statement query: one network round
// trip instead of eight, which matters on a hosted database.
const BATCH = [
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;",
    ...CHECKS.map((check) => check.sql),
    "COMMIT;",
].join("\n");

export async function checkInvariants(db = pool) {
    const client = await db.connect();
    try {
        // a multi-statement query returns one result per statement: BEGIN, each check, COMMIT
        const results = /** @type {import("pg").QueryResult[]} */ (/** @type {unknown} */ (await client.query(BATCH)));
        const checkResults = results.slice(1, -1);
        return CHECKS.map((check, i) => ({
            invariant: check.invariant,
            name: check.name,
            description: check.description,
            ok: checkResults[i].rows.length === 0,
            violations: checkResults[i].rows,
        }));
    } catch (err) {
        await client.query("ROLLBACK").catch(() => { });
        throw err;
    } finally {
        client.release();
    }
}

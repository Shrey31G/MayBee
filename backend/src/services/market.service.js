import { HttpError } from "../utils/httpError.js";

// The longest any lock wait in a market write may take (the market row, or a
// user's row another market is using) before the request gives up with a 503,
// instead of holding a pool connection indefinitely behind a stuck transaction.
// LOCK_TIMEOUT_MS is checked at startup (config/env.js); read here on each call.
const DEFAULT_LOCK_TIMEOUT_MS = 5000;
const lockTimeoutMs = () => Number(process.env.LOCK_TIMEOUT_MS) || DEFAULT_LOCK_TIMEOUT_MS;

// Locks one market row until COMMIT or ROLLBACK. Every write that changes a
// market's orders or holdings takes this lock first, so writes to the same
// market run one at a time and can never interleave.
export async function lockMarket(client, marketId) {
    // set_config(..., true) is SET LOCAL with a bound value: it lasts until the
    // end of this transaction only. A plain SET would stick to the connection,
    // and behind Neon's pooler (PgBouncer in transaction mode) that connection
    // is shared with other clients. A timeout raises 55P03, which the route's
    // retryOnConflict turns into a 503.
    await client.query("SELECT set_config('lock_timeout', $1, true)", [`${lockTimeoutMs()}ms`]);

    const { rows } = await client.query(
        `
            SELECT id, title, creator_id, resolution, total_issued, expiry, created_at
            FROM markets
            WHERE id = $1
            FOR UPDATE;
        `, [marketId]
    );
    if (rows.length === 0) {
        throw new HttpError(404, 'Market not found');
    }
    return rows[0];
}

// SQL for a market's status, given the alias of the markets table.
export const marketStatusSql = (m) =>
    `CASE WHEN ${m}.resolution IS NOT NULL THEN 'resolved' WHEN ${m}.expiry <= NOW() THEN 'expired' ELSE 'open' END`;

// SQL for the last traded YES price of the market aliased m. A fill stores the
// taker's price for the taker's side, so a NO fill at 40 is a YES price of 60.
export const lastYesPriceSql = (m) => `(
    SELECT CASE WHEN t.side = 'yes' THEN f.taker_price ELSE 100 - f.taker_price END
    FROM fills f
    JOIN orders t ON t.id = f.taker_order_id
    WHERE f.market_id = ${m}.id
    ORDER BY f.created_at DESC, f.id DESC
    LIMIT 1
)`;

// Every market with its status, categories, best prices, last price and volume.
// best_buy_yes: cheapest way to get YES now, either a resting SELL YES
//   (transfer) or 100 - the highest resting BUY NO (mint).
// best_sell_yes: the highest resting BUY YES (selling only matches buys on
//   the same side). The same for NO.
// recent_volume: contracts traded in the last 7 days, which "trending" sorts by.
const SUMMARY_SQL = `
    SELECT *
    FROM (
        SELECT m.id, m.title, m.categories, m.creator_id, m.resolution, m.total_issued, m.expiry, m.created_at,
               ${marketStatusSql("m")} AS status,
               book.best_buy_yes, book.best_buy_no, book.best_sell_yes, book.best_sell_no,
               ${lastYesPriceSql("m")} AS last_yes_price,
               stats.volume, stats.trade_count, stats.recent_volume
        FROM markets m
        LEFT JOIN LATERAL (
            SELECT
                LEAST(MIN(o.price) FILTER (WHERE o.side = 'yes' AND o.order_type = 'sell'),
                      100 - MAX(o.price) FILTER (WHERE o.side = 'no' AND o.order_type = 'buy')) AS best_buy_yes,
                LEAST(MIN(o.price) FILTER (WHERE o.side = 'no' AND o.order_type = 'sell'),
                      100 - MAX(o.price) FILTER (WHERE o.side = 'yes' AND o.order_type = 'buy')) AS best_buy_no,
                MAX(o.price) FILTER (WHERE o.side = 'yes' AND o.order_type = 'buy') AS best_sell_yes,
                MAX(o.price) FILTER (WHERE o.side = 'no' AND o.order_type = 'buy') AS best_sell_no
            FROM orders o
            WHERE o.market_id = m.id AND o.order_status IN ('open', 'partially_filled')
        ) book ON TRUE
        LEFT JOIN LATERAL (
            SELECT COALESCE(SUM(f.quantity), 0)::int AS volume,
                   COUNT(*)::int AS trade_count,
                   COALESCE(SUM(f.quantity) FILTER (WHERE f.created_at > NOW() - INTERVAL '7 days'), 0)::int AS recent_volume
            FROM fills f
            WHERE f.market_id = m.id
        ) stats ON TRUE
        WHERE ($1::int IS NULL OR m.id = $1)
            AND ($3::text IS NULL OR $3 = ANY(m.categories))
    ) summary
    WHERE ($2::text IS NULL OR summary.status = $2)
    ORDER BY CASE WHEN $4 = 'trending' THEN summary.recent_volume END DESC NULLS LAST,
             summary.created_at DESC, summary.id DESC;
`;

export async function getMarketSummaries(db, { marketId = null, status = null, category = null, sort = 'newest' } = {}) {
    const { rows } = await db.query(SUMMARY_SQL, [marketId, status, category, sort]);
    return rows;
}

// Each category with how many markets are open in it, for the filter bar.
export async function getCategoryCounts(db) {
    const { rows } = await db.query(`
        SELECT category, COUNT(*)::int AS open_markets
        FROM markets m, unnest(m.categories) AS category
        WHERE m.resolution IS NULL AND m.expiry > NOW()
        GROUP BY category;
    `);
    return Object.fromEntries(rows.map((r) => [r.category, r.open_markets]));
}

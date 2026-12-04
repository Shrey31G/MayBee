import { HttpError } from "../utils/httpError.js";

// Locks one market row until COMMIT or ROLLBACK. Every write that changes a
// market's orders or holdings takes this lock first, so writes to the same
// market run one at a time and can never interleave.
export async function lockMarket(client, marketId) {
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

// Every market with its status, best prices, last price and volume.
// best_buy_yes: cheapest way to get YES now, either a resting SELL YES
//   (transfer) or 100 - the highest resting BUY NO (mint).
// best_sell_yes: the highest resting BUY YES (selling only matches buys on
//   the same side). The same for NO.
const SUMMARY_SQL = `
    SELECT *
    FROM (
        SELECT m.id, m.title, m.creator_id, m.resolution, m.total_issued, m.expiry, m.created_at,
               ${marketStatusSql("m")} AS status,
               book.best_buy_yes, book.best_buy_no, book.best_sell_yes, book.best_sell_no,
               ${lastYesPriceSql("m")} AS last_yes_price,
               stats.volume, stats.trade_count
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
            SELECT COALESCE(SUM(f.quantity), 0)::int AS volume, COUNT(*)::int AS trade_count
            FROM fills f
            WHERE f.market_id = m.id
        ) stats ON TRUE
        WHERE ($1::int IS NULL OR m.id = $1)
    ) summary
    WHERE ($2::text IS NULL OR summary.status = $2)
    ORDER BY summary.created_at DESC, summary.id DESC;
`;

export async function getMarketSummaries(db, { marketId = null, status = null } = {}) {
    const { rows } = await db.query(SUMMARY_SQL, [marketId, status]);
    return rows;
}

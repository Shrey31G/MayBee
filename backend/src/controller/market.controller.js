import pool from "../db/pool.js";
import {
    createMarketSchema,
    listMarketsSchema,
    MARKET_CATEGORIES,
    marketIdParamsSchema,
    quantitySchema,
    resolveSchema,
    tradesQuerySchema
} from "../schema/market.schema.js";
import { getCategoryCounts, getMarketSummaries, lockMarket } from "../services/market.service.js";
import { cancelOpenOrders } from "../services/order.service.js";
import { HttpError } from "../utils/httpError.js";
import { isTransient } from "../utils/retry.js";
import { validationFailed } from "../utils/validation.js";

// GET /api/v1/markets?status=open|expired|resolved&category=crypto&sort=newest|trending (public)
export const getMarkets = async (req, res) => {
    const query = listMarketsSchema.safeParse(req.query);
    if (!query.success) return validationFailed(res, query.error);
    const { status, category, sort } = query.data;

    try {
        const markets = await getMarketSummaries(pool, { status: status ?? null, category: category ?? null, sort });
        return res.status(200).json({
            markets
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

// GET /api/v1/markets/categories (public): every category, its label, and how
// many markets are open in it
export const getCategories = async (req, res) => {
    try {
        const counts = await getCategoryCounts(pool);
        return res.status(200).json({
            categories: Object.entries(MARKET_CATEGORIES).map(([slug, label]) => ({
                slug,
                label,
                open_markets: counts[slug] ?? 0
            }))
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

// GET /api/v1/markets/:id (public): the market with best prices, last price and volume
export const getMarket = async (req, res) => {
    const params = marketIdParamsSchema.safeParse(req.params);
    if (!params.success) return validationFailed(res, params.error);

    try {
        const [market] = await getMarketSummaries(pool, { marketId: params.data.id });
        if (!market) {
            return res.status(404).json({ error: "Market not found" });
        }
        return res.status(200).json({ market });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

// GET /api/v1/markets/:id/orderbook (public)
// Resting quantity per price level, for each side's bids (BUY) and asks (SELL).
export const getOrderBook = async (req, res) => {
    const params = marketIdParamsSchema.safeParse(req.params);
    if (!params.success) return validationFailed(res, params.error);

    try {
        // one row per price level; a market with an empty book gives one row of NULLs,
        // and a market that doesn't exist gives no rows
        const { rows } = await pool.query(
            `
                SELECT m.id AS market_id, l.side, l.order_type, l.price, l.quantity, l.orders
                FROM markets m
                LEFT JOIN LATERAL (
                    SELECT side, order_type, price,
                           SUM(remaining_quantity)::int AS quantity, COUNT(*)::int AS orders
                    FROM orders o
                    WHERE o.market_id = m.id AND o.order_status IN ('open', 'partially_filled')
                    GROUP BY side, order_type, price
                ) l ON TRUE
                WHERE m.id = $1;
            `, [params.data.id]
        )
        if (rows.length === 0) {
            return res.status(404).json({ error: "Market not found" });
        }

        const book = { yes: { bids: [], asks: [] }, no: { bids: [], asks: [] } };
        for (const row of rows) {
            if (row.side === null) continue;
            const level = { price: row.price, quantity: row.quantity, orders: row.orders };
            book[row.side][row.order_type === 'buy' ? 'bids' : 'asks'].push(level);
        }
        for (const side of [book.yes, book.no]) {
            side.bids.sort((a, b) => b.price - a.price); // best (highest) bid first
            side.asks.sort((a, b) => a.price - b.price); // best (lowest) ask first
        }

        // A BUY YES fills against a SELL YES (transfer) or a BUY NO at 100 - x (mint),
        // so the cheapest YES is the lower of the two. A SELL only matches BUYs on its side.
        const cheapest = (ask, oppositeBid) => {
            const prices = [ask?.price, oppositeBid === undefined ? undefined : 100 - oppositeBid.price]
                .filter((p) => p !== undefined);
            return prices.length > 0 ? Math.min(...prices) : null;
        };
        const best = {
            buy_yes: cheapest(book.yes.asks[0], book.no.bids[0]),
            buy_no: cheapest(book.no.asks[0], book.yes.bids[0]),
            sell_yes: book.yes.bids[0]?.price ?? null,
            sell_no: book.no.bids[0]?.price ?? null,
        };

        return res.status(200).json({ market_id: params.data.id, ...book, best });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

// GET /api/v1/markets/:id/trades?limit=100 (public): recent fills, newest first,
// each with its YES price (a NO fill at 40 is a YES price of 60)
export const getTrades = async (req, res) => {
    const params = marketIdParamsSchema.safeParse(req.params);
    if (!params.success) return validationFailed(res, params.error);
    const query = tradesQuerySchema.safeParse(req.query);
    if (!query.success) return validationFailed(res, query.error);

    try {
        const marketResult = await pool.query('SELECT id FROM markets WHERE id = $1', [params.data.id]);
        if (marketResult.rowCount === 0) {
            return res.status(404).json({ error: "Market not found" });
        }

        const tradesResult = await pool.query(
            `
                SELECT f.id,
                       CASE WHEN t.side = 'yes' THEN f.taker_price ELSE 100 - f.taker_price END AS yes_price,
                       CASE WHEN t.side = 'no' THEN f.taker_price ELSE 100 - f.taker_price END AS no_price,
                       f.quantity,
                       t.side AS taker_side,
                       t.order_type AS taker_order_type,
                       f.created_at
                FROM fills f
                JOIN orders t ON t.id = f.taker_order_id
                WHERE f.market_id = $1
                ORDER BY f.created_at DESC, f.id DESC
                LIMIT $2;
            `, [params.data.id, query.data.limit]
        )
        return res.status(200).json({ market_id: params.data.id, trades: tradesResult.rows });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export const createMarket = async (req, res) => {
    const result = createMarketSchema.safeParse(req.body);
    const user = req.user;
    if (!result.success) return validationFailed(res, result.error);
    const { title, expiry, categories } = result.data;

    try {
        const marketResult = await pool.query(
            `
                INSERT INTO markets(title, creator_id, expiry, categories)
                VALUES ($1, $2, $3, $4)
                RETURNING id, title, categories, creator_id, total_issued, expiry, created_at, resolution;
            `, [title, user.id, expiry, categories]
        );

        return res.status(201).json({
            message: "Market created successfully",
            market: marketResult.rows[0]
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" })
    }
}

// POST /api/v1/markets/:id/split { quantity }: pay 100¢ per pair, get 1 YES + 1 NO
export const splitContracts = async (req, res) => {
    const params = marketIdParamsSchema.safeParse(req.params);
    if (!params.success) return validationFailed(res, params.error);
    const result = quantitySchema.safeParse(req.body);
    if (!result.success) return validationFailed(res, result.error);

    const market_id = params.data.id;
    const { quantity } = result.data;
    const user = req.user;
    const order_amount = 100 * quantity;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const market = await lockMarket(client, market_id);
        if (market.expiry <= new Date()) {
            throw new HttpError(400, 'Market has expired');
        }
        if (market.resolution !== null) {
            throw new HttpError(400, 'Market already resolved');
        }

        const userResult = await client.query(
            `
                UPDATE users
                SET available_balance = available_balance - $2
                WHERE id = $1 AND available_balance >= $2;
            `, [user.id, order_amount]
        )
        if (userResult.rowCount === 0) {
            throw new HttpError(400, 'Insufficient balance');
        }

        // one upsert for YES and one for NO
        const stockYesResult = await client.query(
            `
                INSERT INTO stock_balance (user_id, market_id, side, available_qty)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (user_id, market_id, side)
                DO UPDATE SET available_qty = stock_balance.available_qty + EXCLUDED.available_qty,
                updated_at = NOW()
                RETURNING user_id, market_id, side, available_qty;
            `, [user.id, market.id, 'yes', quantity]
        )

        const stockNoResult = await client.query(
            `
                INSERT INTO stock_balance(user_id, market_id, side, available_qty)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (user_id, market_id, side)
                DO UPDATE SET available_qty = stock_balance.available_qty + EXCLUDED.available_qty,
                updated_at = NOW()
                RETURNING user_id, market_id, side, available_qty;
            `, [user.id, market.id, 'no', quantity]
        )

        // a split creates no order; it issues new pairs in the market
        // updating market
        await client.query(
            `
                UPDATE markets
                SET total_issued = total_issued + $2
                WHERE id = $1
            `, [market.id, quantity]
        )

        // money leaves the user's available balance: one ledger row
        const ledgerResult = await client.query(
            `
                INSERT INTO wallet_events (user_id, amount, account, trxn_type, market_id)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING user_id, amount, account, trxn_type, market_id;
            `, [user.id, -100 * quantity, 'available', 'split', market.id]
        )

        await client.query('COMMIT');

        return res.status(201).json({
            message: "Split successfull",
            split: ledgerResult.rows[0]
        })
    } catch (err) {
        await client.query('ROLLBACK');
        if (err instanceof HttpError) {
            return res.status(err.status).json({ error: err.message });
        }
        if (isTransient(err)) throw err; // retryOnConflict retries it or answers 503
        console.error(err);
        return res.status(500).json({ error: "Internal server error" })
    } finally {
        client.release();
    }
}

// POST /api/v1/markets/:id/merge { quantity }: a split in reverse.
// Give back 1 YES + 1 NO per pair and get 100¢ per pair.
// Allowed after expiry (it's risk-free), not after resolution.
export const mergeContracts = async (req, res) => {
    const params = marketIdParamsSchema.safeParse(req.params);
    if (!params.success) return validationFailed(res, params.error);
    const result = quantitySchema.safeParse(req.body);
    if (!result.success) return validationFailed(res, result.error);

    const { quantity } = result.data;
    const user = req.user;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const market = await lockMarket(client, params.data.id);
        if (market.resolution !== null) {
            throw new HttpError(400, 'Market already resolved');
        }

        // take `quantity` from both the YES and the NO row; only available
        // contracts count (ones locked in open SELL orders can't be merged)
        const taken = await client.query(
            `
                UPDATE stock_balance
                SET available_qty = available_qty - $3, updated_at = NOW()
                WHERE user_id = $1 AND market_id = $2 AND available_qty >= $3
                RETURNING side;
            `, [user.id, market.id, quantity]
        )
        if (taken.rowCount < 2) {
            throw new HttpError(400, 'Insufficient contracts: merging needs 1 YES and 1 NO per pair');
        }

        // the pairs stop existing
        await client.query(
            `
                UPDATE markets
                SET total_issued = total_issued - $2
                WHERE id = $1;
            `, [market.id, quantity]
        )

        await client.query(
            `
                UPDATE users
                SET available_balance = available_balance + $2
                WHERE id = $1;
            `, [user.id, 100 * quantity]
        )

        // money enters the user's available balance: one ledger row
        const ledgerResult = await client.query(
            `
                INSERT INTO wallet_events (user_id, amount, account, trxn_type, market_id)
                VALUES ($1, $2, 'available', 'merge', $3)
                RETURNING user_id, amount, account, trxn_type, market_id;
            `, [user.id, 100 * quantity, market.id]
        )

        await client.query('COMMIT');

        return res.status(201).json({
            message: "Merge successful",
            merge: ledgerResult.rows[0]
        })
    } catch (err) {
        await client.query('ROLLBACK');
        if (err instanceof HttpError) {
            return res.status(err.status).json({ error: err.message });
        }
        if (isTransient(err)) throw err; // retryOnConflict retries it or answers 503
        console.error(err);
        return res.status(500).json({ error: "Internal server error" })
    } finally {
        client.release();
    }
}

// POST /api/v1/markets/:id/resolve { outcome } (admin): settle the market.
// 1. cancel every open order, so all locked money and contracts go back
// 2. record the outcome
// 3. pay 100¢ per winning contract, one payout row per winner
// stock_balance rows stay as they are: they're the record of who held what.
export const resolveMarket = async (req, res) => {
    const params = marketIdParamsSchema.safeParse(req.params);
    if (!params.success) return validationFailed(res, params.error);
    const result = resolveSchema.safeParse(req.body);
    if (!result.success) return validationFailed(res, result.error);

    const { outcome } = result.data;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const market = await lockMarket(client, params.data.id);
        if (market.resolution !== null) {
            throw new HttpError(409, 'Market already resolved');
        }

        const cancelled = await cancelOpenOrders(client, { marketId: market.id });

        const marketResult = await client.query(
            `
                UPDATE markets
                SET resolution = $2
                WHERE id = $1
                RETURNING id, title, creator_id, resolution, total_issued, expiry, created_at;
            `, [market.id, outcome]
        )

        // every open order was just cancelled, so locked_qty is 0 here;
        // adding it anyway keeps the payout right even if that ever changes
        await client.query(
            `
                UPDATE users u
                SET available_balance = u.available_balance + 100 * (s.available_qty + s.locked_qty)
                FROM stock_balance s
                WHERE s.user_id = u.id
                    AND s.market_id = $1
                    AND s.side = $2
                    AND s.available_qty + s.locked_qty > 0;
            `, [market.id, outcome]
        )

        // money enters each winner's available balance: one ledger row each
        const payoutResult = await client.query(
            `
                INSERT INTO wallet_events (user_id, amount, account, trxn_type, market_id)
                SELECT user_id, 100 * (available_qty + locked_qty), 'available', 'payout', market_id
                FROM stock_balance
                WHERE market_id = $1 AND side = $2 AND available_qty + locked_qty > 0
                ORDER BY user_id
                RETURNING user_id, amount;
            `, [market.id, outcome]
        )

        await client.query('COMMIT');

        return res.status(200).json({
            message: "Market resolved",
            market: marketResult.rows[0],
            cancelled_orders: cancelled.length,
            payouts: payoutResult.rows,
            total_paid: payoutResult.rows.reduce((sum, row) => sum + row.amount, 0)
        })
    } catch (err) {
        await client.query('ROLLBACK');
        if (err instanceof HttpError) {
            return res.status(err.status).json({ error: err.message });
        }
        if (isTransient(err)) throw err; // retryOnConflict retries it or answers 503
        console.error(err);
        return res.status(500).json({ error: "Internal server error" })
    } finally {
        client.release();
    }
}

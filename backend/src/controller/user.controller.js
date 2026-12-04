import pool from "../db/pool.js";
import { listFillsSchema, onrampSchema } from "../schema/user.schema.js";
import { lastYesPriceSql, marketStatusSql } from "../services/market.service.js";
import { HttpError } from "../utils/httpError.js";
import { validationFailed } from "../utils/validation.js";

export const onrampMoney = async (req, res) => {
    const result = onrampSchema.safeParse(req.body);
    const user = req.user;
    if (!result.success) {
        return res.status(400).json({
            error: "Validation failed",
            details: result.error.issues.map((issue) => ({
                field: issue.path.join(', '),
                error: issue.message
            }))
        })
    }
    const { amount } = result.data;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const moneyProfile = await client.query(
            `
                UPDATE users
                SET available_balance = available_balance + $1
                WHERE id = $2
                RETURNING available_balance, locked_balance;          
            `, [amount, user.id]
        )

        if (moneyProfile.rowCount === 0) {
            throw new HttpError(404, 'User not found')
        }

        await client.query(
            `
                INSERT INTO wallet_events (user_id, amount, account, trxn_type)
                VALUES ($1, $2, 'available','onramp');
            `, [user.id, amount]
        )

        await client.query('COMMIT');

        return res.status(200).json({
            message: "Money added successfully",
            available_balance: moneyProfile.rows[0].available_balance,
            amount: amount
        })
    } catch (err) {
        await client.query('ROLLBACK');
        if (err instanceof HttpError) {
            return res.status(err.status).json({ error: err.message });
        }
        console.error(err);
        return res.status(500).json({ error: "Internal server error" })
    } finally {
        client.release();
    }
}

export const userProfile = async (req, res) => {
    const user = req.user;
    return res.status(200).json({ user })
}

export const userTransactions = async (req, res) => {
    const user = req.user;
    try {
        const trxnResult = await pool.query(
            `
                SELECT id, amount, account, trxn_type, market_id, fills_id, order_id, created_at
                FROM wallet_events
                WHERE user_id = $1
                ORDER BY created_at DESC, id DESC;             
            `, [user.id]
        )
        return res.status(200).json({
            transactions: trxnResult.rows
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            error: "Internal server error"
        })
    }
}

// GET /api/v1/user/fills?market_id=1&limit=100: my fills, newest first.
// price is what I traded at: the maker's price if I was the maker, the
// taker's price if I was the taker (a user is never both, self-trades are skipped).
export const userFills = async (req, res) => {
    const query = listFillsSchema.safeParse(req.query);
    if (!query.success) return validationFailed(res, query.error);
    const { market_id, limit } = query.data;
    const user = req.user;

    try {
        const fillsResult = await pool.query(
            `
                SELECT f.id AS fill_id, f.market_id, m.title AS market_title, o.id AS order_id,
                       CASE WHEN o.id = f.maker_order_id THEN 'maker' ELSE 'taker' END AS role,
                       o.side, o.order_type,
                       CASE WHEN o.id = f.maker_order_id THEN f.maker_price ELSE f.taker_price END AS price,
                       f.quantity, f.created_at
                FROM orders o
                JOIN fills f ON f.maker_order_id = o.id OR f.taker_order_id = o.id
                JOIN markets m ON m.id = f.market_id
                WHERE o.user_id = $1
                    AND ($2::int IS NULL OR f.market_id = $2)
                ORDER BY f.created_at DESC, f.id DESC
                LIMIT $3;
            `, [user.id, market_id ?? null, limit]
        )
        return res.status(200).json({
            fills: fillsResult.rows
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

// GET /api/v1/user/portfolio: my balances and every position I hold.
// payout is null while the market is unresolved, then what I was paid for
// that side (0 for the losing side).
export const userPortfolio = async (req, res) => {
    const user = req.user;

    try {
        const positionsResult = await pool.query(
            `
                SELECT s.market_id, m.title AS market_title, s.side,
                       s.available_qty, s.locked_qty, s.available_qty + s.locked_qty AS quantity,
                       ${marketStatusSql("m")} AS market_status,
                       m.resolution, m.expiry,
                       CASE WHEN m.resolution IS NULL THEN NULL
                            WHEN m.resolution = s.side THEN COALESCE(p.amount, 0)
                            ELSE 0 END AS payout,
                       ${lastYesPriceSql("m")} AS last_yes_price
                FROM stock_balance s
                JOIN markets m ON m.id = s.market_id
                LEFT JOIN LATERAL (
                    SELECT SUM(w.amount)::int AS amount
                    FROM wallet_events w
                    WHERE w.user_id = s.user_id AND w.market_id = s.market_id AND w.trxn_type = 'payout'
                ) p ON TRUE
                WHERE s.user_id = $1 AND s.available_qty + s.locked_qty > 0
                ORDER BY (m.resolution IS NOT NULL), m.expiry, s.market_id, s.side;
            `, [user.id]
        )
        return res.status(200).json({
            balances: {
                available: user.available_balance,
                locked: user.locked_balance,
                total: user.available_balance + user.locked_balance
            },
            positions: positionsResult.rows
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

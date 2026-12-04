import pool from "../db/pool.js";
import { createMarketSchema, splitSchema } from "../schema/market.schema.js";
import { HttpError } from "../utils/httpError.js";

export const getMarkets = async (req, res) => {
    try {
        const result = await pool.query(
            `
                SELECT id,creator_id, title, resolution, total_issued, expiry, created_at
                FROM markets
                ORDER BY created_at DESC, id DESC; 
            `
        )
        return res.status(200).json({
            markets: result.rows
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export const createMarket = async (req, res) => {
    const result = createMarketSchema.safeParse(req.body);
    const user = req.user;
    if (!result.success) {
        return res.status(400).json({
            error: "Validation error",
            details: result.error.issues.map((issue) => ({
                field: issue.path.join(', '),
                error: issue.message
            }))
        })
    }
    const { title, expiry } = result.data;

    try {
        const marketResult = await pool.query(
            `
                INSERT INTO markets(title, creator_id, expiry)
                VALUES ($1, $2, $3)
                RETURNING id, title, creator_id, total_issued, expiry, created_at, resolution;             
            `, [title, user.id, expiry]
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

export const splitContracts = async (req, res) => {
    const result = splitSchema.safeParse(req.body);
    if (!result.success) {
        return res.status(400).json({
            error: "Validation failed",
            details: result.error.issues.map((issue) => ({
                field: issue.path.join(', '),
                error: issue.message
            }))
        })
    }

    const { market_id, quantity } = result.data;
    const user = req.user;
    const order_amount = 100 * quantity;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const marketResult = await client.query(
            `
                SELECT id, title, creator_id, resolution, total_issued, expiry, created_at
                FROM markets
                WHERE id = $1
                FOR UPDATE;
            `, [market_id]
        )

        if (marketResult.rowCount === 0) {
            throw new HttpError(404, 'Market not found');
        }

        const market = marketResult.rows[0];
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
        console.error(err);
        return res.status(500).json({ error: "Internal server error" })
    } finally {
        client.release();
    }
}
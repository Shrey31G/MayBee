import pool from "../db/pool.js";
import { onrampSchema } from "../schema/user.schema.js";
import { HttpError } from "../utils/httpError.js";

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
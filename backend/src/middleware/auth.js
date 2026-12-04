import jwt from "jsonwebtoken";
import pool from "../db/pool.js";

export const requireAuth = async (req, res, next) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
        return res.status(401).json({
            error: "Unauthorized"
        })
    }
    let payload;
    try {
        payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
        // a bad or expired token is an expected 401, not a server error
        return res.status(401).json({ error: "Invalid or expired token" })
    }
    try {
        const { rows } = await pool.query(
            `
                SELECT id, name, email, available_balance, locked_balance, role,created_at
                FROM users
                WHERE id = $1;            
            `, [payload.sub]
        )
        if (rows.length === 0) {
            return res.status(401).json({
                error: "User not found"
            })
        }
        req.user = rows[0];
        next();
    } catch (error) {
        console.error(error);
        return res.status(500).json({
            error: "Internal server error"
        })
    }
}

export const adminCheck = (req, res, next) => {
    const user = req.user;
    if (user.role !== 'admin') {
        return res.status(403).json({
            error: "Forbidden"
        })
    }
    next();
}

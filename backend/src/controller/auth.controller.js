import pool from "../db/pool.js";
import { signinSchema, signupSchema } from "../schema/auth.schema.js";
import jwt from "jsonwebtoken";

export const signUp = async (req, res) => {
    const result = signupSchema.safeParse(req.body);
    if (!result.success) {
        return res.status(400).json({
            error: "Validation failed",
            details: result.error.issues.map((issue) => ({
                field: issue.path.join(', '),
                error: issue.message
            }))
        })
    }
    const { name, email, password } = result.data;

    try {
        const hash_password = await Bun.password.hash(password);
        const { rows } = await pool.query(
            `
                INSERT INTO users (name, email, hash_password)
                VALUES ($1, $2, $3)
                RETURNING id,name, email, created_at            
            `, [name, email, hash_password]
        );
        return res.status(201).json({
            message: "User registered successfully",
            user: rows[0]
        })
    } catch (err) {
        if (err.code === "23505") {
            return res.status(409).json({
                error: "Email already registered"
            })
        }
        console.error(err);
        return res.status(500).json({
            error: "Internal server error"
        })
    }
}
export const signIn = async (req, res) => {
    const result = signinSchema.safeParse(req.body);
    if (!result.success) {
        return res.status(400).json({
            error: "Validation failed",
            details: result.error.issues.map((issue) => ({
                field: issue.path.join(', '),
                error: issue.message
            }))
        })
    }

    const { email, password } = result.data;
    try {
        const checkUser = await pool.query(
            `
                SELECT id, hash_password
                FROM users
                WHERE email = $1;            
            `, [email]
        )
        if (checkUser.rowCount === 0) {
            return res.status(401).json({
                error: "Invalid email or password"
            })
        }

        const user = checkUser.rows[0];
        const verifyPassword = await Bun.password.verify(password, user.hash_password);
        if (!verifyPassword) {
            return res.status(401).json({
                error: "Invalid email or password"
            })
        }

        const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '1d', algorithm: 'HS256' });
        return res.status(200).json({
            message: "Login successful",
            token: token
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            error: "Internal server error"
        })
    }
}
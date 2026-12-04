import { randomBytes } from "node:crypto";
import pool from "../db/pool.js";
import { signinSchema, signupSchema } from "../schema/auth.schema.js";
import { validationFailed } from "../utils/validation.js";
import jwt from "jsonwebtoken";

// A real argon2 hash of a random password nobody knows, made once at startup
// with the same settings as real hashes. Sign-in for an email that doesn't
// exist still runs one password check against it, so both answers take the
// same time and response time can't reveal which emails have accounts.
const dummyHash = Bun.password.hash(randomBytes(32).toString("hex"));

export const signUp = async (req, res) => {
    const result = signupSchema.safeParse(req.body);
    if (!result.success) return validationFailed(res, result.error);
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
    if (!result.success) return validationFailed(res, result.error);

    const { email, password } = result.data;
    try {
        const checkUser = await pool.query(
            `
                SELECT id, hash_password
                FROM users
                WHERE email = $1;
            `, [email]
        )

        // always verify exactly once: against the user's hash, or the dummy one
        const user = checkUser.rows[0];
        const verifyPassword = await Bun.password.verify(password, user?.hash_password ?? await dummyHash);
        if (!user || !verifyPassword) {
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

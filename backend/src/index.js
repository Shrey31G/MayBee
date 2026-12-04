import { app } from "./app.js";
import pool from "./db/pool.js";

const PORT = process.env.PORT || 3000;

if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Add it to backend/.env (see .env.example).");
    process.exit(1);
}

if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET is not set. Add it to backend/.env (see .env.example).");
    process.exit(1);
}

try {
    await pool.query("SELECT 1");
    console.log("DATABASE CONNECTED");
} catch (error) {
    console.error("CANNOT CONNECT TO DATABASE,", error);
    process.exit(1);
}

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
})
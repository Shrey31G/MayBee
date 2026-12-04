import { app } from "./app.js";
import pool from "./db/pool.js";

const PORT = process.env.PORT || 3000;

if (!process.env.JWT_SECRET) {
    console.error("JWT secret not found");
    process.exit(1);
}

try {
    await pool.query("SELECT 1");
    console.log("DATABASE CONNECTED");
} catch (error) {
    console.log("CANNOT CONNECT TO DATABSE,", error);
    process.exit(1);
}

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
})
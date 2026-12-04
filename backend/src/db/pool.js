import { Pool } from "pg";

// One connection string for every environment: local Postgres or Neon.
// SSL comes from the URL itself (Neon's URL ends in ?sslmode=require), so
// switching databases means changing DATABASE_URL only, never this code.
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// An idle client can be dropped by the server (Neon does this when it scales
// to zero). Without this listener that error would crash the process.
pool.on("error", (err) => {
    console.error("Idle database client error", err);
});

export default pool;

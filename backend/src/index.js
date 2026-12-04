import { app } from "./app.js";
import { loadEnv } from "./config/env.js";
import pool from "./db/pool.js";
import { withConnectRetry } from "./utils/retry.js";

// Check every env var before touching the database. The pool above is lazy:
// it doesn't connect until the first query.
let env;
try {
    env = loadEnv();
} catch (err) {
    console.error(err.message);
    process.exit(1);
}

if (env.TRUST_PROXY > 0) {
    app.set('trust proxy', env.TRUST_PROXY);
}

try {
    // a hosted database may need a moment to wake up, so allow a few tries
    await withConnectRetry(() => pool.query("SELECT 1"));
    console.log("DATABASE CONNECTED");
} catch (error) {
    console.error("CANNOT CONNECT TO DATABASE,", error);
    process.exit(1);
}

app.listen(env.PORT, () => {
    console.log(`Server running on port ${env.PORT}`);
})

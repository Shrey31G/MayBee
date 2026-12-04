// Applies the database schema and migrations.
//
//   bun run db:migrate        uses DATABASE_URL
//   bun run db:migrate:test   uses TEST_DATABASE_URL
//
// Order: src/db/schema.sql (the baseline), then src/db/migrations/NNN_name.sql
// in number order. Each file runs once, inside its own transaction, and is
// recorded in the schema_migrations table, so re-running this is always safe.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { describeDatabase, isSameDatabase } from "../src/db/dbUrl.js";
import { withConnectRetry } from "../src/utils/retry.js";

const DB_DIR = path.join(import.meta.dir, "..", "src", "db");
const MIGRATIONS_DIR = path.join(DB_DIR, "migrations");
const MIGRATION_NAME = /^(\d+)_[\w-]+\.sql$/;
// Any fixed number works. Every run takes this lock, so two runs never overlap.
const LOCK_KEY = 4_221_337;

function fail(message) {
    console.error(message);
    process.exit(1);
}

const useTestDb = process.argv.includes("--test");
const envName = useTestDb ? "TEST_DATABASE_URL" : "DATABASE_URL";
const connectionString = process.env[envName];

if (!connectionString) {
    fail(`${envName} is not set. Add it to backend/.env (see .env.example).`);
}

let target;
try {
    target = describeDatabase(connectionString);
} catch {
    fail(`${envName} is not a valid Postgres connection string.`);
}

if (useTestDb && process.env.DATABASE_URL && isSameDatabase(connectionString, process.env.DATABASE_URL)) {
    fail("TEST_DATABASE_URL points to the same database as DATABASE_URL. Use a separate test database.");
}

async function listMigrations() {
    let names;
    try {
        names = await readdir(MIGRATIONS_DIR);
    } catch (err) {
        if (err.code === "ENOENT") return [];
        throw err;
    }

    const migrations = [];
    for (const name of names) {
        const match = MIGRATION_NAME.exec(name);
        if (match) {
            migrations.push({ name, number: Number(match[1]), file: path.join(MIGRATIONS_DIR, name) });
        } else if (name.endsWith(".sql")) {
            console.warn(`Ignoring ${name}: migration files must be named like 001_add_column.sql`);
        }
    }

    migrations.sort((a, b) => a.number - b.number);
    for (let i = 1; i < migrations.length; i++) {
        if (migrations[i].number === migrations[i - 1].number) {
            fail(`Two migrations share the number ${migrations[i].number}: ${migrations[i - 1].name} and ${migrations[i].name}`);
        }
    }
    return migrations;
}

// Runs work() between BEGIN and COMMIT while holding the migration lock.
// pg_advisory_xact_lock is released at COMMIT/ROLLBACK, so it also works
// through Neon's pooler (PgBouncer in transaction mode).
async function inTransaction(client, work) {
    await client.query("BEGIN");
    try {
        await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
        const result = await work();
        await client.query("COMMIT");
        return result;
    } catch (err) {
        await client.query("ROLLBACK").catch(() => { });
        throw err;
    }
}

const files = [
    { name: "schema.sql", file: path.join(DB_DIR, "schema.sql") },
    ...(await listMigrations()),
];

console.log(`Migrating ${target}`);
let client;

try {
    // a pg Client can't reconnect after a failed connect, so each try gets a new one
    client = await withConnectRetry(async () => {
        const candidate = new pg.Client({ connectionString });
        try {
            await candidate.connect();
            return candidate;
        } catch (err) {
            await candidate.end().catch(() => { });
            throw err;
        }
    });
} catch (err) {
    if (err.code === "3D000") {
        fail(`Cannot connect: ${err.message}. Create the database first, then run this again.`);
    }
    fail(`Cannot connect: ${err.message}`);
}

let current = null;
try {
    await inTransaction(client, () =>
        client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                filename TEXT PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
        `)
    );

    let appliedCount = 0;
    for (const migration of files) {
        current = migration.name;
        const applied = await inTransaction(client, async () => {
            const done = await client.query(
                "SELECT 1 FROM schema_migrations WHERE filename = $1",
                [migration.name]
            );
            if (done.rowCount > 0) return false;

            await client.query(await readFile(migration.file, "utf8"));
            await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [migration.name]);
            return true;
        });
        console.log(`  ${applied ? "applied        " : "already applied"}  ${migration.name}`);
        if (applied) appliedCount++;
    }

    console.log(appliedCount === 0 ? "Already up to date." : `Done. Applied ${appliedCount} file(s).`);
} catch (err) {
    console.error(`Migration failed${current ? ` in ${current}` : ""}: ${err.message}`);
    process.exitCode = 1;
} finally {
    await client.end();
}

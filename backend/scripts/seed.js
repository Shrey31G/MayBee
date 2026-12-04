// Fills the database with demo data so the app looks alive: an admin, five
// traders, six markets (four open, one expired, one resolved), price history
// and a resting order book in every open market.
//
//   bun run db:seed            refuses if the database already has users
//   bun run db:seed --force    DELETES ALL DATA first, then seeds
//
// Uses DATABASE_URL. Everything after user creation goes through the real API
// (started in this process), so the matching engine makes every trade and the
// ledger invariants hold exactly as they would for real users.
import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { app } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { describeDatabase } from "../src/db/dbUrl.js";
import { checkInvariants } from "../src/db/invariants.js";
import pool from "../src/db/pool.js";
import { withConnectRetry } from "../src/utils/retry.js";

const DAY = 24 * 60 * 60 * 1000;
const DEMO_PASSWORD = "maybee-demo";

const ADMIN = { name: "MayBee Admin", email: "admin@example.com" };
const TRADERS = [
    { name: "Asha Rao", email: "asha@example.com" },
    { name: "Ben Carter", email: "ben@example.com" },
    { name: "Chloe Martin", email: "chloe@example.com" },
    { name: "Dev Patel", email: "dev@example.com" },
    { name: "Elena Rossi", email: "elena@example.com" },
];
const TRADER_FUNDS = 300_000; // $3,000 of demo money each

// fair: the YES price (in cents) the history drifts around
const MARKETS = [
    { days: 3, fair: 34, title: (d) => `Will it rain in Mumbai on ${d}?` },
    { days: 26, fair: 41, title: (d) => `Will Bitcoin close above $120,000 on ${d}?` },
    { days: 14, fair: 57, title: () => "Will India win the next Test match against Australia?" },
    { days: 45, fair: 63, title: () => "Will the RBI cut the repo rate at its next policy meeting?" },
    // these two expired 30 minutes ago, after all of their (backdated) trading
    { days: -0.02, fair: 72, title: (d) => `Will the Sensex close higher on ${d} than a week before?`, state: "expired" },
    { days: -0.02, fair: 81, title: (d) => `Will it be sunny in Bengaluru on ${d}?`, state: "resolved", outcome: "yes" },
];

const formatDate = (date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// small seeded random generator, so every seed run builds the same history
function makeRandom(seed) {
    let state = seed >>> 0;
    return (n) => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (((t ^ (t >>> 14)) >>> 0) % n);
    };
}

function makeApi(baseUrl) {
    // Retries a 503 (a lock timeout, or a deadlock that ran out of retries).
    // Markets are seeded in parallel by the same traders, so they collide, and
    // a 503 always means the request was rolled back, so sending it again is safe.
    return async function call(method, path, token, body) {
        for (let attempt = 1; ; attempt += 1) {
            const res = await fetch(baseUrl + path, {
                method,
                headers: {
                    ...(token ? { authorization: `Bearer ${token}` } : {}),
                    ...(body ? { "content-type": "application/json" } : {}),
                },
                body: body ? JSON.stringify(body) : undefined,
            });
            const data = await res.json().catch(() => null);
            if (res.status === 503 && attempt < 10) {
                await pause(250 * attempt + Math.random() * 250);
                continue;
            }
            if (!res.ok) {
                throw new Error(`${method} ${path} failed with ${res.status}: ${data?.error ?? "no body"}`);
            }
            return data;
        }
    };
}

async function createAccount(db, { name, email, role = "user" }, password) {
    const hash = await Bun.password.hash(password);
    const { rows } = await db.query(
        `
            INSERT INTO users (name, email, hash_password, role)
            VALUES ($1, $2, $3, $4)
            RETURNING id, name, email;
        `, [name, email, hash, role]
    );
    const user = rows[0];
    user.token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    return user;
}

async function seedMarket(call, db, admin, traders, spec, index, tradesPerMarket) {
    const random = makeRandom(1000 + index);
    const expiry = new Date(Date.now() + spec.days * DAY);
    // the API only accepts a future expiry; past ones are set in SQL at the end
    const createExpiry = spec.days > 0 ? expiry : new Date(Date.now() + DAY);
    const { market } = await call("POST", "/api/v1/markets", admin.token, {
        title: spec.title(formatDate(expiry)),
        expiry: createExpiry,
    });

    const makers = [traders[index % traders.length], traders[(index + 1) % traders.length]];
    const buyers = traders.filter((t) => !makers.includes(t));
    for (const maker of makers) {
        await call("POST", `/api/v1/markets/${market.id}/split`, maker.token, { quantity: 40 });
    }

    const order = (user, side, order_type, price, quantity) =>
        call("POST", "/api/v1/orders", user.token, { market_id: market.id, side, order_type, price, quantity });
    const expectFilled = (res) => {
        if (res.order.order_status !== "filled") {
            throw new Error(`seed expected a fill in market ${market.id}, got ${res.order.order_status}`);
        }
    };

    // price history: a random walk around the fair price, one trade per step,
    // each a transfer (a maker sells YES or NO) or a mint (two buyers meet)
    let price = spec.fair;
    for (let step = 0; step < tradesPerMarket; step += 1) {
        price = clamp(price + random(7) - 3, 10, 90);
        const quantity = 1 + random(4);
        if (step % 3 === 2) {
            const noBuyer = buyers[random(buyers.length)];
            const yesBuyer = buyers.filter((b) => b !== noBuyer)[random(buyers.length - 1)];
            await order(noBuyer, "no", "buy", 100 - price, quantity);
            expectFilled(await order(yesBuyer, "yes", "buy", price, quantity));
        } else {
            const maker = makers[step % 2];
            const buyer = buyers[random(buyers.length)];
            const side = random(2) ? "yes" : "no";
            const sidePrice = side === "yes" ? price : 100 - price;
            await order(maker, side, "sell", sidePrice, quantity);
            expectFilled(await order(buyer, side, "buy", sidePrice, quantity));
        }
    }

    // a resting book around the last price, with nothing crossing
    await order(makers[0], "yes", "sell", price + 3, 5);
    await order(makers[1], "yes", "sell", price + 6, 8);
    await order(makers[1], "no", "sell", 100 - price + 3, 6);
    await order(buyers[0], "yes", "buy", price - 3, 6);
    await order(buyers[1], "yes", "buy", price - 6, 4);
    await order(buyers[2], "no", "buy", 100 - price - 4, 5);

    if (spec.state === "expired" || spec.state === "resolved") {
        await db.query("UPDATE markets SET expiry = $2 WHERE id = $1", [market.id, expiry]);
    }
    if (spec.state === "resolved") {
        await call("POST", `/api/v1/markets/${market.id}/resolve`, admin.token, { outcome: spec.outcome });
    }
    return market;
}

// The seed runs in a minute or two. Stretch that minute over the past week,
// keeping the exact order of everything, so the price charts have history.
// Only display timestamps change; amounts and invariants don't.
async function spreadOverPastWeek(db, startedAt, finishedAt) {
    const columns = [
        ["users", "created_at"],
        ["markets", "created_at"],
        ["orders", "created_at"], ["orders", "updated_at"],
        ["fills", "created_at"],
        ["stock_balance", "created_at"], ["stock_balance", "updated_at"],
        ["wallet_events", "created_at"],
    ];
    // ends an hour ago, so it's all before the two markets that expired 30 minutes ago
    const { rows } = await db.query("SELECT NOW() - INTERVAL '7 days' AS target_start, NOW() - INTERVAL '1 hour' AS target_end");
    const { target_start, target_end } = rows[0];
    const ratio = (target_end - target_start) / Math.max(1, finishedAt - startedAt);
    for (const [table, column] of columns) {
        await db.query(
            `
                UPDATE ${table}
                SET ${column} = $3::timestamptz + (${column} - $1::timestamptz) * $4::float8
                WHERE ${column} BETWEEN $1 AND $2;
            `, [startedAt, finishedAt, target_start, ratio]
        );
    }
}

export async function seed({ baseUrl, db, tradesPerMarket = 12, adminPassword, log = console.log }) {
    const call = makeApi(baseUrl);
    const startedAt = (await db.query("SELECT NOW() AS now")).rows[0].now;

    adminPassword ??= process.env.SEED_ADMIN_PASSWORD || randomBytes(9).toString("base64url");
    const admin = await createAccount(db, { ...ADMIN, role: "admin" }, adminPassword);
    const traders = [];
    for (const trader of TRADERS) {
        const user = await createAccount(db, trader, DEMO_PASSWORD);
        await call("POST", "/api/v1/user/onramp", user.token, { amount: TRADER_FUNDS });
        traders.push(user);
    }
    log(`Created ${traders.length} traders and an admin. Seeding ${MARKETS.length} markets...`);

    // markets run in parallel; the same traders trade in several of them, so
    // the occasional cross-market deadlock is retried by the API itself.
    // allSettled waits for every market, so a failure never leaves requests
    // still running in the background.
    const settled = await Promise.allSettled(
        MARKETS.map((spec, index) => seedMarket(call, db, admin, traders, spec, index, tradesPerMarket))
    );
    const failed = settled.find((s) => s.status === "rejected");
    if (failed) throw failed.reason;
    const markets = settled.map((s) => s.value);

    const finishedAt = (await db.query("SELECT NOW() AS now")).rows[0].now;
    await spreadOverPastWeek(db, startedAt, finishedAt);

    return { admin: { email: ADMIN.email, password: adminPassword }, traders: TRADERS.map((t) => t.email), demoPassword: DEMO_PASSWORD, markets };
}

async function main() {
    const force = process.argv.includes("--force");
    let env;
    try {
        env = loadEnv();
    } catch (err) {
        console.error(err.message);
        process.exit(1);
    }

    const target = describeDatabase(env.DATABASE_URL);
    console.log(`Seeding ${target}`);
    try {
        await withConnectRetry(() => pool.query("SELECT 1"));
        const { rows } = await pool.query(`
            SELECT to_regclass('public.idempotency_keys') IS NOT NULL AS has_keys,
                   EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_name = 'fills' AND column_name = 'market_id') AS has_fill_market
        `);
        if (!rows[0].has_keys || !rows[0].has_fill_market) {
            console.error("The database is missing migrations. Run `bun run db:migrate` first.");
            process.exitCode = 1;
            return;
        }

        const users = (await pool.query("SELECT COUNT(*)::int AS count FROM users")).rows[0].count;
        if (users > 0 && !force) {
            console.error(`Refusing to seed: ${target} already has ${users} users.`);
            console.error("Run `bun run db:seed --force` to DELETE ALL DATA in it and seed from scratch.");
            process.exitCode = 1;
            return;
        }
        if (users > 0) {
            console.warn(`--force: deleting all data in ${target}...`);
            await pool.query(
                "TRUNCATE idempotency_keys, wallet_events, fills, stock_balance, orders, markets, users RESTART IDENTITY CASCADE"
            );
        }

        const server = app.listen(0, "127.0.0.1");
        await new Promise((resolve) => server.once("listening", resolve));
        try {
            const result = await seed({ baseUrl: `http://127.0.0.1:${server.address().port}`, db: pool });
            const checks = await checkInvariants();
            console.log(`\nSeeded ${result.markets.length} markets.`);
            console.log(`Invariants: ${checks.every((c) => c.ok) ? "all passing" : "FAILING, see /api/v1/admin/reconcile"}`);
            console.log(`\nAdmin:   ${result.admin.email} / ${result.admin.password}   (shown once, keep it)`);
            console.log(`Traders: ${result.traders.join(", ")} / ${result.demoPassword}`);
        } finally {
            server.closeAllConnections?.();
            server.close();
        }
    } catch (err) {
        console.error(`Seed failed: ${err.message}`);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

if (import.meta.main) {
    await main();
}

// Fills the database with demo data so the app looks alive: an admin, twelve
// traders with positions in many markets, and 31 markets on real questions
// across every category (most open, some awaiting a result, some resolved),
// each with weeks of price history and a resting order book.
//
//   bun run db:seed            refuses if the database already has users
//   bun run db:seed --force    DELETES ALL DATA first, then seeds
//
// Uses DATABASE_URL. Everything after account creation goes through the real
// API (started in this process), so the matching engine makes every trade and
// the ledger invariants hold exactly as they would for real users.
import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { app } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { describeDatabase } from "../src/db/dbUrl.js";
import { checkInvariants } from "../src/db/invariants.js";
import pool from "../src/db/pool.js";
import { withConnectRetry } from "../src/utils/retry.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const DEMO_PASSWORD = "maybee-demo";
const TRADER_FUNDS = 500_000; // $5,000 of demo money each

const ADMIN = { name: "MayBee Admin", email: "admin@example.com" };
const TRADERS = [
    "Asha Rao", "Ben Carter", "Chloe Martin", "Dev Patel", "Elena Rossi", "Farah Khan",
    "Gabriel Silva", "Hana Kim", "Ishaan Mehta", "Julia Novak", "Kofi Mensah", "Lucia Torres",
].map((name) => ({ name, email: `${name.split(" ")[0].toLowerCase()}@example.com` }));

const at = (iso) => new Date(iso);

// fair: the YES price (cents) its history drifts around, from where the
// question stood in early December 2026. The first six cover every state, so
// a short run (the tests) still shows open, expired and resolved markets.
export const MARKETS = [
    { title: "Will Spain win the 2026 FIFA World Cup?", categories: ["sports"], expiry: at("2026-07-19T22:00:00Z"), fair: 24, state: "resolved", outcome: "yes" },
    { title: "Will the RBI raise the repo rate at its December 4, 2026 meeting?", categories: ["economics"], expiry: at("2026-12-04T04:30:00Z"), fair: 72, state: "expired" },
    { title: "Will the Fed raise rates at its December 9, 2026 meeting?", categories: ["economics", "finance"], expiry: at("2026-12-09T19:00:00Z"), fair: 93 },
    { title: "Will Bitcoin close above $50,000 on December 31, 2026?", categories: ["crypto", "finance"], expiry: at("2026-12-31T23:59:00Z"), fair: 31 },
    { title: "Will Central Park record measurable snow on Christmas Day 2026?", categories: ["weather"], expiry: at("2026-12-26T05:00:00Z"), fair: 13 },
    { title: "Will Hakeem Jeffries be elected Speaker of the House on January 3, 2027?", categories: ["politics"], expiry: at("2027-01-03T23:00:00Z"), fair: 90 },

    { title: "Will Democrats win control of the US Senate in the 2026 midterms?", categories: ["elections", "politics"], expiry: at("2026-11-04T05:00:00Z"), fair: 47, state: "resolved", outcome: "yes" },
    { title: "Will Artemis II launch before May 1, 2026?", categories: ["tech-science"], expiry: at("2026-04-30T23:00:00Z"), fair: 62, state: "resolved", outcome: "yes" },
    { title: "Will US payrolls for November 2026 show the economy lost jobs?", categories: ["economics"], expiry: at("2026-12-04T13:30:00Z"), fair: 33, state: "expired" },
    { title: "Will the Fed raise rates again at its January 27, 2027 meeting?", categories: ["economics"], expiry: at("2027-01-27T19:00:00Z"), fair: 41 },
    { title: "Will the RBI raise the repo rate again at its February 2027 meeting?", categories: ["economics"], expiry: at("2027-02-05T05:30:00Z"), fair: 37 },
    { title: "Will the Fed chair say “recession” at the December 9, 2026 press conference?", categories: ["mentions", "economics"], expiry: at("2026-12-09T21:00:00Z"), fair: 33 },
    { title: "Will the S&P 500 close above 7,500 on December 31, 2026?", categories: ["finance"], expiry: at("2026-12-31T21:00:00Z"), fair: 19 },
    { title: "Will SpaceX stock (SPCX) close above its $135 IPO price on December 31, 2026?", categories: ["finance", "companies"], expiry: at("2026-12-31T21:00:00Z"), fair: 52 },
    { title: "Will Bitcoin trade below $40,000 before January 31, 2027?", categories: ["crypto"], expiry: at("2027-01-31T23:59:00Z"), fair: 56 },
    { title: "Will gold close above $4,000 an ounce on December 31, 2026?", categories: ["commodities", "finance"], expiry: at("2026-12-31T22:00:00Z"), fair: 17 },
    { title: "Will WTI crude settle below $80 a barrel on December 31, 2026?", categories: ["commodities"], expiry: at("2026-12-31T22:00:00Z"), fair: 36 },
    { title: "Will the US federal government shut down before February 1, 2027?", categories: ["politics"], expiry: at("2027-02-01T05:00:00Z"), fair: 22 },
    { title: "Will Marine Le Pen reach the run-off of the 2027 French presidential election?", categories: ["elections"], expiry: at("2027-04-18T18:00:00Z"), fair: 83 },
    { title: "Will Édouard Philippe reach the run-off of the 2027 French presidential election?", categories: ["elections"], expiry: at("2027-04-18T18:00:00Z"), fair: 39 },
    { title: "Will the BJP win the 2027 Uttar Pradesh assembly election?", categories: ["elections", "politics"], expiry: at("2027-03-31T12:00:00Z"), fair: 71 },
    { title: "Will the San Francisco 49ers win Super Bowl LXI?", categories: ["sports"], expiry: at("2027-02-15T03:00:00Z"), fair: 19 },
    { title: "Will Arsenal win the 2026-27 Premier League?", categories: ["sports"], expiry: at("2027-05-23T17:00:00Z"), fair: 47 },
    { title: "Will Jannik Sinner win the 2027 Australian Open men's singles title?", categories: ["sports"], expiry: at("2027-01-31T12:00:00Z"), fair: 34 },
    { title: "Will The Odyssey win Best Picture at the 2027 Oscars?", categories: ["culture"], expiry: at("2027-03-15T04:00:00Z"), fair: 58 },
    { title: "Will Dune: Part Three gross over $1 billion worldwide by March 31, 2027?", categories: ["culture", "companies"], expiry: at("2027-03-31T23:00:00Z"), fair: 36 },
    { title: "Will the President say “tariff” in the 2027 State of the Union address?", categories: ["mentions", "politics"], expiry: at("2027-03-15T04:00:00Z"), fair: 86 },
    { title: "Will Apple announce a foldable iPhone before October 1, 2027?", categories: ["companies", "tech-science"], expiry: at("2027-10-01T00:00:00Z"), fair: 61 },
    { title: "Will OpenAI release GPT-6 before July 1, 2027?", categories: ["tech-science", "companies"], expiry: at("2027-07-01T00:00:00Z"), fair: 44 },
    { title: "Will 2026 be confirmed as the hottest year on record?", categories: ["weather", "tech-science"], expiry: at("2027-01-15T12:00:00Z"), fair: 27 },
    { title: "Will Delhi's air quality index top 450 on New Year's Day 2027?", categories: ["weather"], expiry: at("2027-01-02T00:00:00Z"), fair: 30 },
];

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
                throw new Error(`${method} ${path} failed with ${res.status}: ${/** @type {any} */ (data)?.error ?? "no body"}`);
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

const dbNow = async (db) => (await db.query("SELECT NOW() AS now")).rows[0].now;

async function seedMarket(call, db, admin, traders, spec, index, tradesPerMarket) {
    const random = makeRandom(1000 + index);
    const started = await dbNow(db);
    // the API only takes a future expiry; past ones are set in SQL afterwards
    const createExpiry = spec.expiry > new Date(Date.now() + HOUR) ? spec.expiry : new Date(Date.now() + DAY);
    const { market } = await call("POST", "/api/v1/markets", admin.token, {
        title: spec.title,
        expiry: createExpiry,
        categories: spec.categories,
    });

    // two market makers split pairs to sell; four other traders buy
    const n = traders.length;
    const makers = [traders[index % n], traders[(index + 5) % n]];
    const buyers = [1, 3, 7, 9].map((k) => traders[(index + k) % n]);
    for (const maker of makers) {
        await call("POST", `/api/v1/markets/${market.id}/split`, maker.token, { quantity: 100 });
    }

    const order = (user, side, order_type, price, quantity) =>
        call("POST", "/api/v1/orders", user.token, { market_id: market.id, side, order_type, price, quantity });
    const expectFilled = (res) => {
        if (res.order.order_status !== "filled") {
            throw new Error(`seed expected a fill in market ${market.id}, got ${res.order.order_status}`);
        }
    };

    // price history: a random walk pulled toward the fair price, one trade per
    // step: a transfer (a maker sells YES or NO) or a mint (two buyers meet)
    let price = clamp(spec.fair + random(13) - 6, 7, 93);
    const steps = tradesPerMarket + random(Math.max(1, Math.ceil(tradesPerMarket / 2)));
    for (let step = 0; step < steps; step += 1) {
        price = clamp(Math.round(price + random(7) - 3 + (spec.fair - price) * 0.2), 7, 93);
        const quantity = 1 + random(6);
        if (step % 3 === 2) {
            const noBuyer = buyers[random(buyers.length)];
            const others = buyers.filter((b) => b !== noBuyer);
            const yesBuyer = others[random(others.length)];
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
    await order(makers[0], "yes", "sell", price + 3, 5 + random(10));
    await order(makers[1], "yes", "sell", price + 6, 5 + random(15));
    await order(makers[1], "no", "sell", 100 - price + 3, 4 + random(10));
    await order(buyers[0], "yes", "buy", price - 3, 4 + random(10));
    await order(buyers[1 % buyers.length], "yes", "buy", price - 6, 3 + random(12));
    await order(buyers[2 % buyers.length], "no", "buy", 100 - price - 4, 3 + random(10));

    const tradingDone = await dbNow(db);
    if (spec.state === "expired" || spec.state === "resolved") {
        await db.query("UPDATE markets SET expiry = $2 WHERE id = $1", [market.id, spec.expiry]);
    }
    if (spec.state === "resolved") {
        await call("POST", `/api/v1/markets/${market.id}/resolve`, admin.token, { outcome: spec.outcome });
    }
    return { market, spec, started, tradingDone };
}

// The seed takes a few minutes; spread each market's activity over a window
// that fits its story, keeping the exact order of everything: an open market
// traded over the past three weeks, a closed one in the month before it
// closed. A resolved market's payouts land a few hours after its expiry.
// Only display timestamps change; amounts and invariants don't.
async function backdate(db, seeded, accounts) {
    const now = Date.now();
    const tables = [
        ["orders", "created_at"], ["orders", "updated_at"],
        ["fills", "created_at"],
        ["stock_balance", "created_at"], ["stock_balance", "updated_at"],
        ["wallet_events", "created_at"],
    ];
    let earliest = now;

    for (const { market, spec, started, tradingDone } of seeded) {
        const closed = spec.state === "expired" || spec.state === "resolved";
        const end = closed ? spec.expiry.getTime() - HOUR : now - 30 * 60 * 1000;
        const start = end - (closed ? 30 : 21) * DAY;
        earliest = Math.min(earliest, start);
        const ratio = (end - start) / Math.max(1, tradingDone - started);

        for (const [table, column] of tables) {
            await db.query(
                `
                    UPDATE ${table}
                    SET ${column} = $3::timestamptz + (${column} - $1::timestamptz) * $4::float8
                    WHERE market_id = $5 AND ${column} BETWEEN $1 AND $2;
                `, [started, tradingDone, new Date(start), ratio, market.id]
            );
            if (spec.state === "resolved") {
                // the resolve step: its cancels and payouts, after the market closed
                await db.query(
                    `UPDATE ${table} SET ${column} = $2 WHERE market_id = $1 AND ${column} > $3;`,
                    [market.id, new Date(spec.expiry.getTime() + 3 * HOUR), tradingDone]
                );
            }
        }
        await db.query("UPDATE markets SET created_at = $2 WHERE id = $1", [market.id, new Date(start - DAY)]);
    }

    // everyone joined, and added their demo money, before the first market opened
    const joined = new Date(earliest - 7 * DAY);
    const ids = accounts.map((a) => a.id);
    await db.query("UPDATE users SET created_at = $2 WHERE id = ANY($1)", [ids, joined]);
    await db.query("UPDATE wallet_events SET created_at = $2 WHERE market_id IS NULL AND user_id = ANY($1)", [ids, new Date(joined.getTime() + HOUR)]);
}

// Runs tasks with at most `limit` in flight; waits for all of them, so a
// failure never leaves requests running in the background.
async function inBatches(items, limit, task) {
    const results = new Array(items.length);
    let next = 0;
    let failure = null;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            try {
                results[i] = await task(items[i], i);
            } catch (err) {
                failure ??= err;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    if (failure) throw failure;
    return results;
}

/**
 * @param {{ baseUrl: string, db: import("pg").Pool, tradesPerMarket?: number, limit?: number, adminPassword?: string, log?: (...args: any[]) => void }} options
 */
export async function seed({ baseUrl, db, tradesPerMarket = 10, limit = MARKETS.length, adminPassword, log = console.log }) {
    const call = makeApi(baseUrl);

    adminPassword ??= process.env.SEED_ADMIN_PASSWORD || randomBytes(9).toString("base64url");
    const admin = await createAccount(db, { ...ADMIN, role: "admin" }, adminPassword);
    const traders = [];
    for (const trader of TRADERS) {
        const user = await createAccount(db, trader, DEMO_PASSWORD);
        await call("POST", "/api/v1/user/onramp", user.token, { amount: TRADER_FUNDS });
        traders.push(user);
    }

    const specs = MARKETS.slice(0, limit);
    log(`Created ${traders.length} traders and an admin. Seeding ${specs.length} markets...`);
    // four markets at a time: the same traders trade in several of them, so the
    // occasional cross-market deadlock is retried by the API itself
    const seeded = await inBatches(specs, 4, (spec, index) => seedMarket(call, db, admin, traders, spec, index, tradesPerMarket));

    await backdate(db, seeded, [admin, ...traders]);
    return {
        admin: { email: ADMIN.email, password: adminPassword },
        traders: TRADERS.map((t) => t.email),
        demoPassword: DEMO_PASSWORD,
        markets: seeded.map((s) => s.market),
    };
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
                           WHERE table_name = 'markets' AND column_name = 'categories') AS has_categories
        `);
        if (!rows[0].has_keys || !rows[0].has_categories) {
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
            const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
            const result = await seed({ baseUrl: `http://127.0.0.1:${port}`, db: pool });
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

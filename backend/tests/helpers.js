import { afterAll, afterEach, beforeAll, beforeEach, expect, setDefaultTimeout } from "bun:test";
import jwt from "jsonwebtoken";
import { app } from "../src/app.js";
import pool from "../src/db/pool.js";
import { checkInvariants } from "../src/db/invariants.js";
import { resetRateLimits } from "../src/middleware/rateLimit.js";
import { withConnectRetry } from "../src/utils/retry.js";

export { pool };

export const getBaseUrl = () => baseUrl;

let server;
let baseUrl;

// Call once at the top of every test file: starts the app on a random port,
// empties the database before each test, and checks every invariant after it.
export function useTestApp() {
    // A hosted test database (like Neon) adds a network round trip to every
    // query, and one matching test runs dozens of them. Bun's default is 5s,
    // and setDefaultTimeout only applies to the file that calls it.
    setDefaultTimeout(30_000);

    beforeAll(async () => {
        // the first connection of a fresh process sometimes hits a DNS hiccup
        // (seen with Bun on Windows), so warm the pool up with a few tries
        await withConnectRetry(() => pool.query("SELECT 1"));
        server = app.listen(0, "127.0.0.1");
        await new Promise((resolve, reject) => {
            server.once("listening", resolve);
            server.once("error", reject);
        });
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    afterAll(async () => {
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
    });

    beforeEach(resetDatabase);
    afterEach(reconcile);
}

export async function resetDatabase() {
    resetRateLimits();
    await pool.query(
        "TRUNCATE idempotency_keys, wallet_events, fills, stock_balance, orders, markets, users RESTART IDENTITY CASCADE"
    );
}

// Fails the test with the list of broken invariants and the rows that break them.
export async function reconcile() {
    const results = await checkInvariants();
    const broken = results
        .filter((r) => !r.ok)
        .map(({ invariant, name, violations }) => ({ invariant, name, violations }));
    expect(broken).toEqual([]);
}

// HTTP

// body: an object is sent as JSON; a string is sent as-is (for malformed JSON tests).
/**
 * @param {string} method
 * @param {string} path
 * @param {{ token?: string, body?: unknown }} [options]
 * @returns {Promise<{ status: number, body: any }>}
 */
export async function api(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";

    const res = await fetch(baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}

export const placeOrder = (user, order) =>
    api("POST", "/api/v1/orders", { token: user.token, body: order });

export const cancelOrder = (user, orderId) =>
    api("POST", `/api/v1/orders/${orderId}/cancel`, { token: user.token });

export const split = (user, marketId, quantity) =>
    api("POST", `/api/v1/markets/${marketId}/split`, { token: user.token, body: { quantity } });

export const merge = (user, marketId, quantity) =>
    api("POST", `/api/v1/markets/${marketId}/merge`, { token: user.token, body: { quantity } });

// resolves through the real endpoint, as a fresh admin
export async function resolveMarket(marketId, outcome) {
    const admin = await createUser({ name: "admin", role: "admin" });
    return api("POST", `/api/v1/markets/${marketId}/resolve`, { token: admin.token, body: { outcome } });
}

// Fixtures

export const TEST_PASSWORD = "password123";
let passwordHash; // argon2 is slow on purpose, so hash once per run
let userCounter = 0;

// Creates a user straight in the database (signup, signin and onramp have
// their own tests) and signs a token the way signin does. funds are written
// exactly as onramp writes them: the balance plus one 'onramp' ledger row,
// all in one statement, so a test pays one network round trip per user.
export async function createUser({ name = "user", role = "user", funds = 0 } = {}) {
    passwordHash ??= await Bun.password.hash(TEST_PASSWORD);
    userCounter += 1;
    const { rows } = await pool.query(
        `
            WITH new_user AS (
                INSERT INTO users (name, email, hash_password, role, available_balance)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING id, name, email, role
            ), funding AS (
                INSERT INTO wallet_events (user_id, amount, account, trxn_type)
                SELECT id, $5, 'available', 'onramp' FROM new_user WHERE $5 > 0
            )
            SELECT * FROM new_user;
        `,
        [`${name} ${userCounter}`, `${name}${userCounter}@example.com`, passwordHash, role, funds]
    );
    const user = rows[0];
    user.token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    return user;
}

/**
 * @param {{ title?: string, expiry?: Date, categories?: string[], admin?: { token: string } }} [options]
 *   admin: who creates it (a new admin user when left out)
 */
export async function createMarket({
    title = "Will it rain in Mumbai tomorrow?",
    expiry = new Date(Date.now() + 24 * 60 * 60 * 1000),
    categories = ["weather"],
    admin,
} = {}) {
    admin ??= await createUser({ name: "admin", role: "admin" });
    const res = await api("POST", "/api/v1/markets", { token: admin.token, body: { title, expiry, categories } });
    expect(res.status).toBe(201);
    return res.body.market;
}

// A user with money who has split `quantity` pairs, so they hold YES and NO to sell.
export async function createHolder(marketId, quantity, { name = "holder", extraFunds = 0 } = {}) {
    const user = await createUser({ name, funds: quantity * 100 + extraFunds });
    const res = await split(user, marketId, quantity);
    expect(res.status).toBe(201);
    return user;
}

// The API refuses an expiry in the past, so tests move it there in SQL.
export async function expireMarket(marketId) {
    await pool.query("UPDATE markets SET expiry = NOW() - INTERVAL '1 minute' WHERE id = $1", [marketId]);
}

// Reading state

export async function balances(userId) {
    const { rows } = await pool.query(
        "SELECT available_balance AS available, locked_balance AS locked FROM users WHERE id = $1",
        [userId]
    );
    return rows[0];
}

// { yes: { available, locked }, no: { available, locked } }, zeros when there is no row
export async function holdings(userId, marketId) {
    const { rows } = await pool.query(
        "SELECT side, available_qty, locked_qty FROM stock_balance WHERE user_id = $1 AND market_id = $2",
        [userId, marketId]
    );
    const result = { yes: { available: 0, locked: 0 }, no: { available: 0, locked: 0 } };
    for (const row of rows) {
        result[row.side] = { available: row.available_qty, locked: row.locked_qty };
    }
    return result;
}

export async function getOrderRow(orderId) {
    const { rows } = await pool.query(
        "SELECT id, user_id, side, order_type, price, quantity, remaining_quantity, order_status FROM orders WHERE id = $1",
        [orderId]
    );
    return rows[0];
}

export async function getMarketRow(marketId) {
    const { rows } = await pool.query("SELECT id, total_issued, resolution FROM markets WHERE id = $1", [marketId]);
    return rows[0];
}

export async function ledger(userId) {
    const { rows } = await pool.query(
        "SELECT amount, account, trxn_type, market_id, order_id, fills_id FROM wallet_events WHERE user_id = $1 ORDER BY id",
        [userId]
    );
    return rows;
}

export async function fillRows() {
    const { rows } = await pool.query(
        "SELECT maker_order_id, taker_order_id, quantity, maker_price, taker_price FROM fills ORDER BY id"
    );
    return rows;
}

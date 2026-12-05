import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import path from "node:path";
import { seed } from "../scripts/seed.js";
import { api, createUser, getBaseUrl, pool, useTestApp } from "./helpers.js";

useTestApp();

describe("seed", () => {
    test("builds markets in every state with categories, history and a live book, and every invariant holds", async () => {
        // the first six of the 31 cover every state; the full run takes minutes over a remote database
        const result = await seed({ baseUrl: getBaseUrl(), db: pool, tradesPerMarket: 3, limit: 6, adminPassword: "admin-pass-for-tests", log: () => { } });

        expect(result.markets).toHaveLength(6);
        const { markets } = (await api("GET", "/api/v1/markets")).body;
        expect(markets.map((m) => m.status).sort()).toEqual(["expired", "open", "open", "open", "open", "resolved"]);
        for (const market of markets) {
            expect(market.volume).toBeGreaterThan(0);
            expect(market.last_yes_price).not.toBeNull();
            expect(market.categories.length).toBeGreaterThan(0);
        }

        // a resolved market's trades happened before it closed, its payouts after
        const resolved = markets.find((m) => m.status === "resolved");
        const times = await pool.query(
            `SELECT (SELECT MAX(created_at) FROM fills WHERE market_id = $1) AS last_fill,
                    (SELECT MIN(created_at) FROM wallet_events WHERE market_id = $1 AND trxn_type = 'payout') AS paid`,
            [resolved.id]
        );
        expect(times.rows[0].last_fill.getTime()).toBeLessThan(new Date(resolved.expiry).getTime());
        expect(times.rows[0].paid.getTime()).toBeGreaterThan(new Date(resolved.expiry).getTime());

        // open markets have both sides of a book
        const open = markets.find((m) => m.status === "open");
        const book = (await api("GET", `/api/v1/markets/${open.id}/orderbook`)).body;
        for (const side of [book.yes, book.no]) {
            expect(side.bids.length).toBeGreaterThan(0);
        }
        expect(book.yes.asks.length).toBeGreaterThan(0);

        // trades were spread over the past week, oldest first, all before now
        const { rows } = await pool.query("SELECT MIN(created_at) AS first, MAX(created_at) AS last FROM fills");
        expect(Date.now() - rows[0].first.getTime()).toBeGreaterThan(5 * 24 * 60 * 60 * 1000);
        expect(rows[0].last.getTime()).toBeLessThan(Date.now());

        // the seeded logins work
        const login = await api("POST", "/api/v1/auth/signin", { body: { email: result.admin.email, password: "admin-pass-for-tests" } });
        expect(login.status).toBe(200);
        // the after-each reconcile checks all the invariants
    }, 180_000);

    test("the CLI refuses a database that already has users, unless --force", async () => {
        await createUser();
        // run the real script against the test database; the URL comes from
        // this process's environment, and the temp folder has no .env to load
        const proc = Bun.spawn(["bun", path.join(import.meta.dir, "..", "scripts", "seed.js")], {
            cwd: tmpdir(),
            env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
            stdout: "pipe",
            stderr: "pipe",
        });
        const exitCode = await proc.exited;
        const stderr = await new Response(proc.stderr).text();

        expect(exitCode).toBe(1);
        expect(stderr).toContain("Refusing to seed");
        expect(stderr).toContain("--force");
        expect(Number((await pool.query("SELECT COUNT(*) FROM users")).rows[0].count)).toBe(1);
    }, 60_000);
});

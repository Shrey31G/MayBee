// Startup env validation. Pure function tests: no server, no database writes.
import { describe, expect, test } from "bun:test";
import { loadEnv } from "../src/config/env.js";

// a real, valid connection string already in the environment (never written here)
const validUrl = process.env.TEST_DATABASE_URL;
const validSecret = "s".repeat(32);

const problemsWith = (source) => {
    try {
        loadEnv(source);
        return null;
    } catch (err) {
        return err.message;
    }
};

describe("loadEnv", () => {
    test("accepts a valid environment and fills in defaults", () => {
        expect(loadEnv({ DATABASE_URL: validUrl, JWT_SECRET: validSecret })).toEqual({
            DATABASE_URL: validUrl,
            JWT_SECRET: validSecret,
            PORT: 4000,
            TRUST_PROXY: 0,
            LOCK_TIMEOUT_MS: 5000,
            NODE_ENV: "development",
        });
    });

    test("parses PORT and TRUST_PROXY from text, and treats an empty value as unset", () => {
        const env = loadEnv({ DATABASE_URL: validUrl, JWT_SECRET: validSecret, PORT: "4000", TRUST_PROXY: "1", NODE_ENV: "" });
        expect(env).toMatchObject({ PORT: 4000, TRUST_PROXY: 1, NODE_ENV: "development" });
        expect(loadEnv({ DATABASE_URL: validUrl, JWT_SECRET: validSecret, PORT: "" }).PORT).toBe(4000);
    });

    test("lists every problem at once", () => {
        const message = problemsWith({ PORT: "abc" });
        expect(message).toContain("DATABASE_URL: is required");
        expect(message).toContain("JWT_SECRET: is required");
        expect(message).toContain("PORT:");
    });

    test.each(["not a url", "http://localhost:5432/app"])("rejects DATABASE_URL %p", (DATABASE_URL) => {
        expect(problemsWith({ DATABASE_URL, JWT_SECRET: validSecret })).toContain("must be a postgres:// or postgresql://");
    });

    test("rejects a short JWT_SECRET without printing it", () => {
        const message = problemsWith({ DATABASE_URL: validUrl, JWT_SECRET: "tooshort-secret-value" });
        expect(message).toContain("JWT_SECRET: must be at least 32 characters");
        expect(message).not.toContain("tooshort-secret-value");
    });
});

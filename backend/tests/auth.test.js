import { describe, expect, test } from "bun:test";
import jwt from "jsonwebtoken";
import { api, pool, useTestApp } from "./helpers.js";

useTestApp();

const alice = { name: "Alice Sharma", email: "alice@example.com", password: "correct-horse-battery" };

const signup = (body) => api("POST", "/api/v1/auth/signup", { body });
const signin = (body) => api("POST", "/api/v1/auth/signin", { body });

describe("signup", () => {
    test("creates a user with zero balances and never returns the password hash", async () => {
        const res = await signup(alice);

        expect(res.status).toBe(201);
        expect(res.body.user).toMatchObject({ id: 1, name: alice.name, email: alice.email });
        expect(res.body.user.hash_password).toBeUndefined();

        const { rows } = await pool.query("SELECT hash_password, role, available_balance, locked_balance FROM users");
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ role: "user", available_balance: 0, locked_balance: 0 });
        expect(rows[0].hash_password).not.toContain(alice.password);
    });

    test("trims and lowercases the email", async () => {
        const res = await signup({ ...alice, email: "  Alice@Example.COM " });
        expect(res.status).toBe(201);
        expect(res.body.user.email).toBe("alice@example.com");

        const login = await signin({ email: "ALICE@example.com", password: alice.password });
        expect(login.status).toBe(200);
    });

    test("rejects a duplicate email with 409", async () => {
        expect((await signup(alice)).status).toBe(201);
        const again = await signup({ ...alice, name: "Someone Else" });
        expect(again.status).toBe(409);
        expect(again.body).toEqual({ error: "Email already registered" });
    });

    test("rejects invalid input with 400 and per-field details", async () => {
        const res = await signup({ name: "Al", email: "not-an-email", password: "short" });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Validation failed");
        expect(res.body.details.map((d) => d.field).sort()).toEqual(["email", "name", "password"]);
    });
});

describe("signin", () => {
    test("returns a token that works on protected routes", async () => {
        await signup(alice);
        const res = await signin({ email: alice.email, password: alice.password });
        expect(res.status).toBe(200);
        expect(typeof res.body.token).toBe("string");

        const profile = await api("GET", "/api/v1/user/profile", { token: res.body.token });
        expect(profile.status).toBe(200);
        expect(profile.body.user).toMatchObject({ email: alice.email, available_balance: 0, locked_balance: 0 });
        expect(profile.body.user.hash_password).toBeUndefined();
    });

    test("wrong password and unknown email get the same 401", async () => {
        await signup(alice);
        const wrongPassword = await signin({ email: alice.email, password: "wrong-password" });
        const unknownEmail = await signin({ email: "nobody@example.com", password: alice.password });

        expect(wrongPassword.status).toBe(401);
        expect(unknownEmail.status).toBe(401);
        expect(wrongPassword.body).toEqual(unknownEmail.body);
    });

    test("rejects invalid input with 400", async () => {
        const res = await signin({ email: "not-an-email", password: "" });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Validation failed");
    });
});

describe("requireAuth", () => {
    const profile = (token) => api("GET", "/api/v1/user/profile", { token });

    test("no token → 401", async () => {
        expect((await profile()).status).toBe(401);
    });

    test("malformed token → 401", async () => {
        expect((await profile("not.a.jwt")).status).toBe(401);
    });

    test("token signed with a different secret → 401", async () => {
        await signup(alice);
        const forged = jwt.sign({ sub: 1 }, "some-other-secret", { algorithm: "HS256" });
        expect((await profile(forged)).status).toBe(401);
    });

    test("expired token → 401", async () => {
        await signup(alice);
        const expired = jwt.sign({ sub: 1, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET, { algorithm: "HS256" });
        expect((await profile(expired)).status).toBe(401);
    });

    test("valid token for a user that doesn't exist → 401", async () => {
        const ghost = jwt.sign({ sub: 999 }, process.env.JWT_SECRET, { algorithm: "HS256" });
        const res = await profile(ghost);
        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: "User not found" });
    });
});

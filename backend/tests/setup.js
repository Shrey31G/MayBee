// Runs before any test file is loaded (see bunfig.toml).
// Points the app at the test database and refuses to run anywhere else,
// because the tests empty every table before each test.
import { describeDatabase, isSameDatabase } from "../src/db/dbUrl.js";

const testUrl = process.env.TEST_DATABASE_URL;

if (!testUrl) {
    throw new Error("TEST_DATABASE_URL is not set. Tests only run against a separate test database (see .env.example).");
}
if (process.env.DATABASE_URL && isSameDatabase(testUrl, process.env.DATABASE_URL)) {
    throw new Error("TEST_DATABASE_URL points to the same database as DATABASE_URL. Refusing to run: the tests empty every table.");
}

// db/pool.js reads DATABASE_URL the first time it is imported, which happens
// after this file runs, so the app's pool connects to the test database.
process.env.DATABASE_URL = testUrl;
process.env.JWT_SECRET = "maybee-test-secret-not-for-real-use-0123456789";

console.log(`Tests use ${describeDatabase(testUrl)}`);

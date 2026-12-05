// Safe to import anywhere, including proxy.ts.

// The httpOnly cookie that holds the API's JWT. The browser stores it but
// JavaScript can't read it; only the Next.js server ever sends the token on.
export const SESSION_COOKIE = "maybee_session";

// Matches the JWT's own lifetime (1 day, set by the API at sign-in).
export const SESSION_MAX_AGE = 60 * 60 * 24;

// Pages that need a signed-in user (checked again on the server in each page).
export const PROTECTED_PATHS = ["/portfolio", "/wallet", "/admin"];

// How often the market page refreshes its book, trades and my orders.
export const POLL_MS = 2500;

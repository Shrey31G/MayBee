import z from "zod";

// Every environment variable the server reads, checked once at startup so a
// missing or malformed value fails loudly with a clear message, instead of
// surfacing later as a confusing connection or auth error.

// `PORT=` with nothing after it arrives as an empty string: treat it as unset
const blankAsUnset = (schema) => z.preprocess((value) => (value === '' ? undefined : value), schema);

const isPostgresUrl = (value) => {
    try {
        return ['postgres:', 'postgresql:'].includes(new URL(value).protocol);
    } catch {
        return false;
    }
};

const envSchema = z.object({
    DATABASE_URL: blankAsUnset(z.string({ error: "is required" })
        .refine(isPostgresUrl, "must be a postgres:// or postgresql:// connection string")),
    // HS256 needs at least 256 bits of key
    JWT_SECRET: blankAsUnset(z.string({ error: "is required" })
        .min(32, "must be at least 32 characters (a long random string)")),
    // 4000 by default: the Next.js frontend runs on 3000
    PORT: blankAsUnset(z.coerce.number().int().min(1).max(65535).default(4000)),
    // How many proxies sit in front of the API (the host's load balancer,
    // say). Express then reads the real client IP from X-Forwarded-For,
    // which the rate limiter needs. 0 = no proxy (local development).
    TRUST_PROXY: blankAsUnset(z.coerce.number().int().min(0).default(0)),
    // longest a market write waits on a lock before answering 503 (see lockMarket)
    LOCK_TIMEOUT_MS: blankAsUnset(z.coerce.number().int().min(100).max(60000).default(5000)),
    NODE_ENV: blankAsUnset(z.enum(['development', 'test', 'production']).default('development')),
});

// Returns the parsed values, or throws one error listing every problem.
// Never includes the values themselves, which may be secrets.
export function loadEnv(source = process.env) {
    const result = envSchema.safeParse(source);
    if (!result.success) {
        const problems = result.error.issues
            .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
            .join('\n');
        throw new Error(`Invalid environment variables:\n${problems}\nSee backend/.env.example.`);
    }
    return result.data;
}

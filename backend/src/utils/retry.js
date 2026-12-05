// Postgres errors where the whole transaction was rolled back and running it
// again is safe and will usually succeed:
//   40P01 deadlock_detected: two transactions waited on each other's row
//         locks (e.g. crossed orders on two markets locking the same two
//         users in opposite order), so Postgres killed one of them
//   40001 serialization_failure
const RETRYABLE_CODES = new Set(['40P01', '40001']);

// 55P03 lock_not_available: a lock wait ran past lock_timeout (see lockMarket).
// We already waited that long, so this one gets a 503 rather than a retry.
const LOCK_TIMEOUT_CODE = '55P03';

export const isRetryable = (err) => RETRYABLE_CODES.has(err?.code);
export const isLockTimeout = (err) => err?.code === LOCK_TIMEOUT_CODE;

// What a write controller re-throws (after its ROLLBACK) for retryOnConflict to handle.
export const isTransient = (err) => isRetryable(err) || isLockTimeout(err);

const BUSY = { error: "The server is busy, please try again" };

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Wraps a write handler. When it throws a retryable database error, the whole
// request runs again, up to `attempts` times, with a short random pause so the
// two sides don't collide again. A lock timeout, or running out of attempts,
// is answered with 503. Nothing was written in either case: it was rolled back.
export const retryOnConflict = (handler, { attempts = 3 } = {}) =>
    async (req, res, next) => {
        for (let attempt = 1; ; attempt += 1) {
            try {
                return await handler(req, res, next);
            } catch (err) {
                if (isLockTimeout(err)) return res.status(503).json(BUSY);
                if (!isRetryable(err)) throw err;
                if (attempt >= attempts) return res.status(503).json(BUSY);
                if (process.env.NODE_ENV !== 'test') {
                    console.warn(`Retrying ${req.method} ${req.originalUrl} after ${err.code} (attempt ${attempt + 1} of ${attempts})`);
                }
                await pause(20 * attempt + Math.random() * 50);
            }
        }
    };

// Network errors worth one more try when first connecting: a DNS hiccup, or a
// hosted database (Neon) still waking up from sleep. Five tries wait 1+2+3+4 =
// 10 seconds in all: Bun on Windows can fail its first few DNS lookups for
// several seconds, which three tries (3 seconds) didn't always cover.
const CONNECT_ERRORS = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED']);

export async function withConnectRetry(fn, { attempts = 5, delayMs = 1000 } = {}) {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await fn();
        } catch (err) {
            if (!CONNECT_ERRORS.has(err?.code) || attempt >= attempts) throw err;
            await pause(delayMs * attempt);
        }
    }
}

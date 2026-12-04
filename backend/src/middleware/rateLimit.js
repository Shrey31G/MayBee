// A small fixed-window rate limiter kept in memory: each key (an IP address,
// or an email for sign-in) gets `max` requests per `windowMs`, then 429.
// Counters live in this process only. That's right for one server; with
// several instances behind a load balancer they'd go in Redis instead.
// req.ip is the real client only when Express trusts the proxy in front of it
// (TRUST_PROXY, see index.js); otherwise every user shares the proxy's IP.

const stores = new Set();

export function rateLimit({ windowMs, max, key = (req) => req.ip, message = "Too many requests, please try again later" }) {
    const hits = new Map(); // key -> { count, resetAt }
    stores.add(hits);

    // forget finished windows so the map doesn't grow forever
    const sweep = setInterval(() => {
        const now = Date.now();
        for (const [k, entry] of hits) {
            if (entry.resetAt <= now) hits.delete(k);
        }
    }, windowMs);
    sweep.unref?.();

    return (req, res, next) => {
        const k = key(req);
        if (k === undefined || k === null || k === '') return next();

        const now = Date.now();
        let entry = hits.get(k);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(k, entry);
        }
        entry.count += 1;

        const secondsLeft = Math.ceil((entry.resetAt - now) / 1000);
        res.set('RateLimit-Limit', String(max));
        res.set('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
        res.set('RateLimit-Reset', String(secondsLeft));

        if (entry.count > max) {
            res.set('Retry-After', String(secondsLeft));
            return res.status(429).json({ error: message });
        }
        next();
    };
}

// For tests: start every test with fresh counters.
export function resetRateLimits() {
    for (const hits of stores) hits.clear();
}

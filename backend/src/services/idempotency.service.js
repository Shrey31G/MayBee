import { createHash } from "node:crypto";
import { HttpError } from "../utils/httpError.js";

// Idempotency-Key: a client that isn't sure its order went through (a timeout,
// a dropped connection) can send the same request again with the same key and
// get the first result back, instead of placing a second order.
// Keys are per user. Only successful responses are stored: a request that
// failed changed nothing (it was rolled back), so running it again is safe.

// Fingerprint of the validated request, to catch a key reused for a different order.
export const hashRequest = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

// The stored { status, body } for this user's key, or null if the key is new.
export async function findStoredResponse(db, userId, key, requestHash) {
    const { rows } = await db.query(
        `
            SELECT request_hash, status_code, response
            FROM idempotency_keys
            WHERE user_id = $1 AND key = $2;
        `, [userId, key]
    );
    if (rows.length === 0) return null;
    if (rows[0].request_hash !== requestHash) {
        throw new HttpError(422, 'This Idempotency-Key was already used for a different request');
    }
    return { status: rows[0].status_code, body: rows[0].response };
}

// Saved in the same transaction as the order, so the two commit together.
// If the same key commits first from a parallel request, this INSERT fails on
// the primary key (see isIdempotencyConflict) and the caller replays that result.
export async function storeResponse(client, userId, key, requestHash, status, body) {
    await client.query(
        `
            INSERT INTO idempotency_keys (user_id, key, request_hash, status_code, response)
            VALUES ($1, $2, $3, $4, $5);
        `, [userId, key, requestHash, status, body]
    );
}

export const isIdempotencyConflict = (err) =>
    err?.code === '23505' && err?.constraint === 'idempotency_keys_pkey';

export const sendStoredResponse = (res, stored) =>
    res.status(stored.status).set('Idempotent-Replayed', 'true').json(stored.body);

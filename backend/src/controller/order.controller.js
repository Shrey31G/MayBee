import pool from "../db/pool.js";
import { idempotencyHeaderSchema, listOrdersSchema, orderIdParamsSchema, orderSchema } from "../schema/order.schema.js";
import {
    findStoredResponse,
    hashRequest,
    isIdempotencyConflict,
    sendStoredResponse,
    storeResponse
} from "../services/idempotency.service.js";
import { lockMarket } from "../services/market.service.js";
import { cancelOpenOrders } from "../services/order.service.js";
import { HttpError } from "../utils/httpError.js";
import { isTransient } from "../utils/retry.js";
import { validationFailed } from "../utils/validation.js";

// GET /api/v1/orders: the signed-in user's orders, newest first.
// Optional filters: ?market_id=1&status=open,partially_filled&limit=50
export const getMyOrders = async (req, res) => {
    const result = listOrdersSchema.safeParse(req.query);
    if (!result.success) return validationFailed(res, result.error);
    const { market_id, status, limit } = result.data;
    const user = req.user;

    try {
        const ordersResult = await pool.query(
            `
                SELECT o.id, o.market_id, m.title AS market_title, o.side, o.order_type, o.price,
                       o.quantity, o.remaining_quantity, o.order_status, o.created_at, o.updated_at
                FROM orders o
                JOIN markets m ON m.id = o.market_id
                WHERE o.user_id = $1
                    AND ($2::int IS NULL OR o.market_id = $2)
                    AND ($3::text[] IS NULL OR o.order_status = ANY($3))
                ORDER BY o.created_at DESC, o.id DESC
                LIMIT $4;
            `, [user.id, market_id ?? null, status ?? null, limit]
        )
        return res.status(200).json({
            orders: ordersResult.rows
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export const createOrder = async (req, res) => {
    const result = orderSchema.safeParse(req.body);
    const user = req.user;
    if (!result.success) return validationFailed(res, result.error);
    const headers = idempotencyHeaderSchema.safeParse({ 'idempotency-key': req.get('Idempotency-Key') });
    if (!headers.success) return validationFailed(res, headers.error);

    const idempotencyKey = headers.data['idempotency-key'];
    const requestHash = idempotencyKey ? hashRequest(result.data) : null;
    const { market_id, side, order_type, quantity, price } = result.data;
    const client = await pool.connect();
    const order_amount = price * quantity;
    try {
        await client.query('BEGIN');

        // same key as an order that already went through: answer with its result
        if (idempotencyKey) {
            const stored = await findStoredResponse(client, user.id, idempotencyKey, requestHash);
            if (stored) {
                await client.query('ROLLBACK');
                return sendStoredResponse(res, stored);
            }
        }

        // locking market
        const market = await lockMarket(client, market_id);
        if (market.expiry <= new Date()) {
            throw new HttpError(400, 'Market has expired');
        }
        if (market.resolution !== null) {
            throw new HttpError(400, 'Market has resolved');
        }

        // we check the order type sell or buy for locking or releasing money or contract
        if (order_type === 'buy') {
            const userResult = await client.query(
                `
                UPDATE users
                SET available_balance = available_balance - $2 , locked_balance = locked_balance + $2      
                WHERE id = $1 AND available_balance >= $2;
            `, [user.id, order_amount]
            )

            if (userResult.rowCount === 0) {
                throw new HttpError(400, 'Insufficient balance');
            }
        } else {
            const balanceResult = await client.query(
                `
                    UPDATE stock_balance 
                    SET available_qty = available_qty - $3 , locked_qty = locked_qty + $3
                    WHERE user_id = $1 AND market_id = $2 AND available_qty >= $3 AND side = $4;
                `, [user.id, market.id, quantity, side]
            )
            if (balanceResult.rowCount === 0) {
                throw new HttpError(400, 'Insufficient contract')
            }
        }

        // first we create order in the orders table
        const orderResult = await client.query(
            `
                INSERT INTO orders (user_id, market_id, side, order_type, quantity, remaining_quantity, price)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                RETURNING  id,market_id, side, order_type, quantity, price, created_at, order_status, remaining_quantity;            
            `, [user.id, market_id, side, order_type, quantity, quantity, price]
        )

        const order = orderResult.rows[0];

        // a buy moves money from available to locked: two ledger rows that sum to 0
        if (order_type === 'buy') {
            await client.query(
                `
                INSERT INTO wallet_events (user_id,amount, account, trxn_type, market_id, order_id)
                VALUES ($1, $2, $3, $4, $5, $6)
            `, [user.id, -order_amount, 'available', 'lock', market_id, order.id]
            )

            await client.query(
                `
                INSERT INTO wallet_events (user_id,amount, account, trxn_type, market_id, order_id)
                VALUES ($1, $2, $3, $4, $5, $6);
            `, [user.id, order_amount, 'locked', 'lock', market_id, order.id]
            )
        }

        let remaining_qty = quantity;
        let fills = [];
        let finalOrder = order;

        // a buy matches resting sells on its side (transfer) and resting buys on the other side (mint)
        if (order_type === 'buy') {
            const candidateResult = await client.query(
                `
                    SELECT id, user_id, remaining_quantity, price, created_at, 'transfer' AS kind, price AS cost
                    FROM orders 
                    WHERE market_id = $1 AND side = $2 AND order_type = 'sell'
                        AND order_status IN ('open', 'partially_filled')
                        AND user_id <> $3 AND price <= $4
                    
                    UNION ALL 

                    SELECT id, user_id, remaining_quantity, price, created_at, 'mint' AS kind, 100 - price AS cost
                    FROM orders 
                    WHERE market_id = $1 AND side = $5 AND order_type = 'buy'
                        AND order_status IN ('open', 'partially_filled')
                        AND user_id <> $3 AND price >= $6 
                    
                    ORDER BY cost ASC, created_at ASC, id ASC;
                `, [market.id, side, user.id, price, side === 'yes' ? 'no' : 'yes', 100 - price]
            )
            const candidates = candidateResult.rows;


            // so this loop is to match the buy order for yes or no with the remaining orders 
            for (const candidate of candidates) {
                if (remaining_qty === 0) break;
                const fillQty = Math.min(remaining_qty, candidate.remaining_quantity);

                // fill order
                const fillResult = await client.query(
                    `
                        INSERT INTO fills (maker_order_id, taker_order_id, quantity, maker_price, taker_price, market_id)
                        VALUES ($1,$2,$3,$4,$5,$6)
                        RETURNING id;
                    `, [candidate.id, order.id, fillQty, candidate.price, candidate.cost, market.id]
                )

                fills.push(fillResult.rows[0]);

                const sellerStatus = candidate.remaining_quantity - fillQty;
                const status = sellerStatus === 0 ? 'filled' : 'partially_filled';

                // maker order update
                await client.query(
                    `
                        UPDATE orders
                        SET remaining_quantity = remaining_quantity + $2 , order_status = $3 , updated_at = NOW()                      
                        WHERE id = $1;                     
                    `, [candidate.id, -fillQty, status]
                )

                if (candidate.kind === 'transfer') {
                    // now maker balance change 
                    await client.query(
                        `
                        UPDATE stock_balance
                        SET locked_qty = locked_qty + $3 , updated_at = NOW()
                        WHERE user_id = $1 AND market_id = $2 AND side = $4;
                    `, [candidate.user_id, market.id, -fillQty, side]
                    )

                    // now maker users 
                    await client.query(
                        `
                        UPDATE users
                        SET available_balance = available_balance + $2 
                        WHERE id = $1;                    
                    `, [candidate.user_id, fillQty * candidate.price]
                    )

                    // maker wallet
                    await client.query(
                        `
                        INSERT INTO wallet_events (user_id, amount, account, trxn_type, market_id, fills_id, order_id)
                        VALUES ($1,$2,$3,$4,$5, $6, $7);                   
                    `, [candidate.user_id, fillQty * candidate.price, 'available', 'trade', market.id, fillResult.rows[0].id, candidate.id]
                    )
                } else {
                    // maker buying here so update users locked
                    await client.query(
                        `
                            UPDATE users 
                            SET locked_balance = locked_balance - $1
                            WHERE id = $2;                        
                        `, [fillQty * candidate.price, candidate.user_id]
                    )

                    // maker buys update balance
                    await client.query(
                        `
                            INSERT INTO stock_balance (user_id, market_id, side, available_qty)
                            VALUES ($1, $2, $3, $4)
                            ON CONFLICT (user_id, market_id, side)
                            DO UPDATE SET available_qty  = stock_balance.available_qty + EXCLUDED.available_qty , updated_at = NOW();
                        `, [candidate.user_id, market.id, side === 'yes' ? 'no' : 'yes', fillQty]
                    )

                    // maker buy opposite ledger
                    await client.query(
                        `
                            INSERT INTO wallet_events (user_id, amount, account, trxn_type, market_id, fills_id, order_id)
                            VALUES ($1, $2, $3, $4, $5, $6, $7);
                        `, [candidate.user_id, -fillQty * candidate.price, 'locked', 'trade', market.id, fillResult.rows[0].id, candidate.id]
                    )

                    // market ticket issue
                    await client.query(
                        `
                            UPDATE markets 
                            SET total_issued = total_issued + $1
                            WHERE id = $2
                            RETURNING id, total_issued;                       
                        `, [fillQty, market.id]
                    )
                }


                const improvement = price - candidate.cost;
                // now taker users 
                await client.query(
                    `
                        UPDATE users
                        SET locked_balance = locked_balance + $2, available_balance = available_balance + $3
                        WHERE id = $1;
                    `, [user.id, -fillQty * price, improvement * fillQty]
                )

                // taker stock balance change
                await client.query(
                    `
                        INSERT INTO stock_balance(user_id, market_id, side, available_qty)
                    VALUES($1, $2, $3, $4)
                        ON CONFLICT(user_id, market_id, side)
                        DO UPDATE SET available_qty = stock_balance.available_qty + EXCLUDED.available_qty, updated_at = NOW();
                    `, [user.id, market.id, side, fillQty]
                )

                // taker wallet event
                await client.query(
                    `INSERT INTO wallet_events(user_id, amount, account, trxn_type, market_id, fills_id, order_id)
                    VALUES($1, $2, $3, $4, $5, $6, $7); `,
                    [user.id, -fillQty * candidate.cost, 'locked', 'trade', market.id, fillResult.rows[0].id, order.id]
                )

                if (improvement > 0) {
                    await client.query(
                        `INSERT INTO wallet_events(user_id, amount, account, trxn_type, market_id, fills_id, order_id)
                    VALUES($1, $2, $3, $4, $5, $6, $7); `,
                        [user.id, -improvement * fillQty, 'locked', 'refund', market.id, fillResult.rows[0].id, order.id]
                    )
                    await client.query(
                        `INSERT INTO wallet_events(user_id, amount, account, trxn_type, market_id, fills_id, order_id)
                    VALUES($1, $2, $3, $4, $5, $6, $7); `,
                        [user.id, improvement * fillQty, 'available', 'refund', market.id, fillResult.rows[0].id, order.id]
                    )
                }
                remaining_qty -= fillQty;
            }
            // taker order update
            if (remaining_qty !== quantity) {          // something filled
                const status = remaining_qty === 0 ? 'filled' : 'partially_filled';
                const updated = await client.query(
                    `
                    UPDATE orders
                    SET remaining_quantity = $2, order_status = $3, updated_at = NOW()
                    WHERE id = $1
                    RETURNING *;
                    `, [order.id, remaining_qty, status]
                );
                finalOrder = updated.rows[0];
            }
        }

        if (order_type === 'sell') {
            const buyOrderResult = await client.query(
                `
                    SELECT * FROM orders
                    WHERE market_id = $1 AND side = $2 AND order_status IN('open', 'partially_filled') AND price >= $3 AND user_id <> $4 AND order_type = 'buy'
                    ORDER BY price DESC, created_at ASC, id ASC;
                    `, [market.id, side, price, user.id]
            )
            const buyOrders = buyOrderResult.rows;

            for (const buyOrder of buyOrders) {
                if (remaining_qty === 0) break;

                const fillQty = Math.min(buyOrder.remaining_quantity, remaining_qty);

                const makerLeft = buyOrder.remaining_quantity - fillQty;
                // fill order

                const fillResult = await client.query(
                    `
                        INSERT INTO fills(maker_order_id, taker_order_id, quantity, maker_price, taker_price, market_id)
                    VALUES($1, $2, $3, $4, $5, $6)
                        RETURNING id;
                    `, [buyOrder.id, order.id, fillQty, buyOrder.price, buyOrder.price, market.id]
                )
                const fillId = fillResult.rows[0].id;
                fills.push(fillResult.rows[0]);
                // maker 

                // 1. UPDATE ORDER
                await client.query(
                    `
                        UPDATE orders 
                        SET remaining_quantity = $2, order_status = $3, updated_at = NOW()
                        WHERE id = $1
                        `, [buyOrder.id, makerLeft, makerLeft === 0 ? 'filled' : 'partially_filled']
                )

                // 2. UPDATE STOCK
                await client.query(
                    `
                        INSERT INTO stock_balance(user_id, market_id, side, available_qty)
                    VALUES($1, $2, $3, $4)
                        ON CONFLICT(user_id, market_id, side)
                        DO UPDATE SET available_qty = stock_balance.available_qty + EXCLUDED.available_qty, updated_at = NOW();
                    `, [buyOrder.user_id, market.id, side, fillQty]
                )

                // 3. UPDATE MONEY 
                await client.query(
                    `
                        UPDATE users 
                        SET locked_balance = locked_balance + $2  
                        WHERE id = $1
                        `, [buyOrder.user_id, -fillQty * buyOrder.price]
                )

                // 4. INSERT WALLET 
                await client.query(
                    `
                        INSERT INTO wallet_events(user_id, amount, account, trxn_type, market_id, fills_id, order_id)
                    VALUES($1, $2, $3, $4, $5, $6, $7);
                    `, [buyOrder.user_id, -fillQty * buyOrder.price, 'locked', 'trade', market.id, fillId, buyOrder.id]
                )

                // taker

                // 1. UPDATE STOCK
                await client.query(
                    `
                        UPDATE stock_balance
                        SET locked_qty = locked_qty + $4, updated_at = NOW()
                        WHERE user_id = $1 AND market_id = $2 AND side = $3;
                    `, [user.id, market.id, side, -fillQty]
                )

                // 2. UPDATE MONEY

                await client.query(
                    `
                        UPDATE users 
                        SET available_balance = available_balance + $2
                        WHERE id = $1;
                    `, [user.id, fillQty * buyOrder.price]
                )

                // 3. INSERT WALLET 

                await client.query(
                    `
                        INSERT INTO wallet_events(user_id, amount, account, trxn_type, market_id, fills_id, order_id)
                    VALUES($1, $2, $3, $4, $5, $6, $7);
                    `, [user.id, fillQty * buyOrder.price, 'available', 'trade', market.id, fillId, order.id]
                )
                remaining_qty -= fillQty;
            }

            // 4.UPDATE ORDER 
            if (remaining_qty !== quantity) {
                const status = remaining_qty === 0 ? 'filled' : 'partially_filled';
                const updatedOrder = await client.query(
                    `
                        UPDATE orders
                        SET remaining_quantity = $2, order_status = $3, updated_at = NOW()
                        WHERE id = $1
                    RETURNING *;
                    `, [order.id, remaining_qty, status]
                )
                finalOrder = updatedOrder.rows[0];
            }
        }

        const responseBody = {
            message: "Order created successfully",
            order: finalOrder,
            fills
        };
        if (idempotencyKey) {
            await storeResponse(client, user.id, idempotencyKey, requestHash, 201, responseBody);
        }

        await client.query('COMMIT');

        return res.status(201).json(responseBody);
    } catch (err) {
        await client.query('ROLLBACK');
        if (err instanceof HttpError) {
            return res.status(err.status).json({ error: err.message });
        }
        if (isIdempotencyConflict(err)) {
            // a parallel request with the same key committed first: answer with its result
            try {
                const stored = await findStoredResponse(pool, user.id, idempotencyKey, requestHash);
                if (stored) return sendStoredResponse(res, stored);
            } catch (lookupErr) {
                if (lookupErr instanceof HttpError) {
                    return res.status(lookupErr.status).json({ error: lookupErr.message });
                }
                throw lookupErr;
            }
        }
        if (isTransient(err)) throw err; // retryOnConflict retries it or answers 503
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
}

// POST /api/v1/orders/:id/cancel: cancel one of my open orders and get back
// what it locked. Allowed after expiry, as long as the market isn't resolved.
export const cancelOrder = async (req, res) => {
    const params = orderIdParamsSchema.safeParse(req.params);
    if (!params.success) return validationFailed(res, params.error);

    const orderId = params.data.id;
    const user = req.user;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        // Look only among my orders. Someone else's order gets the same 404 as
        // a missing one, so order ids can't be probed.
        const owned = await client.query(
            `
                SELECT market_id
                FROM orders
                WHERE id = $1 AND user_id = $2;
            `, [orderId, user.id]
        )
        if (owned.rowCount === 0) {
            throw new HttpError(404, 'Order not found');
        }

        // lock the market first, like every other write to its orders
        const market = await lockMarket(client, owned.rows[0].market_id);
        if (market.resolution !== null) {
            throw new HttpError(400, 'Market has resolved');
        }

        // read the status only now: a fill could have happened before we had the lock
        const current = await client.query(
            `
                SELECT order_status
                FROM orders
                WHERE id = $1;
            `, [orderId]
        )
        const status = current.rows[0].order_status;
        if (status !== 'open' && status !== 'partially_filled') {
            throw new HttpError(400, `Only open orders can be cancelled (this one is ${status})`);
        }

        const [cancelled] = await cancelOpenOrders(client, { marketId: market.id, orderIds: [orderId] });

        await client.query('COMMIT');

        return res.status(200).json({
            message: "Order cancelled",
            order: cancelled
        })
    } catch (err) {
        await client.query('ROLLBACK');
        if (err instanceof HttpError) {
            return res.status(err.status).json({ error: err.message });
        }
        if (isTransient(err)) throw err; // retryOnConflict retries it or answers 503
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
}

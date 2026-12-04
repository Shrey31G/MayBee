// Cancels open orders and gives back what they locked:
//   BUY  -> remaining_quantity x price moves from locked to available,
//           with two 'cancel' ledger rows per order that sum to 0
//   SELL -> remaining_quantity moves from locked_qty back to available_qty
//           (contracts, so no ledger rows)
// remaining_quantity is kept as it was, so a cancelled order still shows how
// much of it never filled.
//
// The caller must already hold the market lock (lockMarket). Used by the
// cancel endpoint (one order) and by resolve (every open order in a market).
// It works on a set of orders, so the number of queries doesn't grow with
// the number of orders.
export async function cancelOpenOrders(client, { marketId, orderIds = null }) {
    const { rows: cancelled } = await client.query(
        `
            UPDATE orders
            SET order_status = 'cancelled', updated_at = NOW()
            WHERE market_id = $1
                AND ($2::int[] IS NULL OR id = ANY($2))
                AND order_status IN ('open', 'partially_filled')
            RETURNING id, user_id, market_id, side, order_type, price, quantity,
                      remaining_quantity, order_status, created_at, updated_at;
        `, [marketId, orderIds]
    );

    const buyIds = cancelled.filter((o) => o.order_type === 'buy').map((o) => o.id);
    const sellIds = cancelled.filter((o) => o.order_type === 'sell').map((o) => o.id);

    if (buyIds.length > 0) {
        // money back: locked -> available, summed per user
        await client.query(
            `
                UPDATE users u
                SET locked_balance = u.locked_balance - r.amount,
                    available_balance = u.available_balance + r.amount
                FROM (
                    SELECT user_id, SUM(remaining_quantity * price) AS amount
                    FROM orders
                    WHERE id = ANY($1)
                    GROUP BY user_id
                ) r
                WHERE u.id = r.user_id;
            `, [buyIds]
        );

        // ledger: per order, one row out of locked and one into available
        await client.query(
            `
                INSERT INTO wallet_events (user_id, amount, account, trxn_type, market_id, order_id)
                SELECT o.user_id, x.amount, x.account, 'cancel', o.market_id, o.id
                FROM orders o
                CROSS JOIN LATERAL (VALUES
                    (-(o.remaining_quantity * o.price), 'locked'),
                    (o.remaining_quantity * o.price, 'available')
                ) AS x(amount, account)
                WHERE o.id = ANY($1)
                ORDER BY o.id;
            `, [buyIds]
        );
    }

    if (sellIds.length > 0) {
        // contracts back: locked_qty -> available_qty, summed per position
        await client.query(
            `
                UPDATE stock_balance s
                SET locked_qty = s.locked_qty - q.qty,
                    available_qty = s.available_qty + q.qty,
                    updated_at = NOW()
                FROM (
                    SELECT user_id, market_id, side, SUM(remaining_quantity) AS qty
                    FROM orders
                    WHERE id = ANY($1)
                    GROUP BY user_id, market_id, side
                ) q
                WHERE s.user_id = q.user_id AND s.market_id = q.market_id AND s.side = q.side;
            `, [sellIds]
        );
    }

    return cancelled;
}

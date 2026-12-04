-- Store the market on each fill, so a market's trades, volume and last
-- price come straight from fills (with an index) instead of a join through
-- orders. Existing fills get the market of their maker order.
ALTER TABLE fills ADD COLUMN IF NOT EXISTS market_id INTEGER REFERENCES markets(id);

UPDATE fills f
SET market_id = o.market_id
FROM orders o
WHERE o.id = f.maker_order_id AND f.market_id IS NULL;

ALTER TABLE fills ALTER COLUMN market_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fills_market_created ON fills (market_id, created_at DESC);

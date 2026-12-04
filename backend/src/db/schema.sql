
CREATE TABLE IF NOT EXISTS users(
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    hash_password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
    available_balance INTEGER NOT NULL DEFAULT 0 CONSTRAINT  ab_non_negative CHECK(available_balance >= 0),
    locked_balance INTEGER NOT NULL DEFAULT 0 CONSTRAINT lb_non_negative CHECK (locked_balance >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS markets (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title TEXT NOT NULL,
    creator_id INTEGER NOT NULL REFERENCES users(id),
    resolution TEXT CHECK (resolution IN ('yes', 'no')),
    total_issued INTEGER NOT NULL DEFAULT 0 CHECK (total_issued >= 0),
    expiry TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders(
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    market_id INTEGER NOT NULL REFERENCES markets(id),
    side TEXT NOT NULL CHECK (side IN ('yes', 'no')),
    order_type TEXT NOT NULL CHECK (order_type IN ('buy', 'sell')),
    order_status TEXT NOT NULL DEFAULT 'open' CHECK (order_status IN ('cancelled', 'open', 'partially_filled', 'filled')),
    quantity INTEGER NOT NULL CONSTRAINT positive_quantity CHECK (quantity > 0),
    remaining_quantity INTEGER NOT NULL CONSTRAINT positive_rem_quantity CHECK (remaining_quantity BETWEEN 0 AND quantity),
    price INTEGER NOT NULL CONSTRAINT positive_price CHECK (price BETWEEN 1 and 99),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fills (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    maker_order_id INTEGER NOT NULL REFERENCES orders(id),
    taker_order_id INTEGER NOT NULL REFERENCES orders(id),
    quantity INTEGER NOT NULL CONSTRAINT non_negative_quantity CHECK (quantity > 0),
    maker_price INTEGER NOT NULL CHECK (maker_price BETWEEN 1 AND 99),
    taker_price INTEGER NOT NULL CHECK (taker_price BETWEEN 1 AND 99),
    CHECK (maker_price = taker_price OR maker_price + taker_price = 100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_balance (
    user_id INTEGER NOT NULL REFERENCES users(id),
    market_id INTEGER NOT NULL REFERENCES markets(id),
    side TEXT NOT NULL CHECK (side IN ('yes', 'no')),
    PRIMARY KEY (user_id, market_id, side),
    available_qty INTEGER NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
    locked_qty INTEGER NOT NULL DEFAULT 0 CHECK (locked_qty >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_events (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    amount INTEGER NOT NULL CHECK (amount <> 0),
    account TEXT NOT NULL CHECK (account IN ('available', 'locked')),
    trxn_type TEXT NOT NULL CHECK (trxn_type IN ('onramp','split', 'merge', 'payout', 'lock', 'trade', 'refund', 'cancel')),
    market_id INTEGER REFERENCES markets(id),
    fills_id INTEGER REFERENCES fills(id),
    order_id INTEGER REFERENCES orders(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_matching
ON orders (market_id, side, order_type, price, created_at)
WHERE order_status IN ('open', 'partially_filled');

CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_events_user_created ON wallet_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_balance_market_side on stock_balance (market_id, side);

CREATE INDEX IF NOT EXISTS idx_fills_maker_order ON fills (maker_order_id);
CREATE INDEX IF NOT EXISTS idx_fills_taker_order ON fills (taker_order_id);
-- Markets belong to one to three categories (Politics, Crypto, Weather, ...),
-- so the markets page can be browsed by topic. An array column keeps it to one
-- table; the CHECK keeps every value to the known list; the GIN index makes
-- "markets in category X" (= ANY(categories)) fast. Markets made before this
-- migration start with none; the API requires at least one for new markets.
ALTER TABLE markets ADD COLUMN IF NOT EXISTS categories TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE markets ADD CONSTRAINT markets_categories_valid CHECK (
    categories <@ ARRAY[
        'elections', 'politics', 'sports', 'culture', 'crypto', 'commodities',
        'weather', 'economics', 'mentions', 'finance', 'companies', 'tech-science'
    ]::text[]
    AND cardinality(categories) <= 3
);

CREATE INDEX IF NOT EXISTS idx_markets_categories ON markets USING GIN (categories);

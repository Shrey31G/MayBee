# Migrations

`../schema.sql` is the baseline. Every schema change after it goes in a new file in this folder, named with a number and a short description, for example `001_add_market_id_to_fills.sql`.

`bun run db:migrate` (or `db:migrate:test`) runs `schema.sql` and then each file here once, in number order. Each file runs inside its own transaction and is recorded in the `schema_migrations` table, so running the command again is always safe.

Rules:

- Never edit a file after it has been applied anywhere. Add a new one instead.
- Each file runs in a transaction, so don't use statements that can't run inside one, such as `CREATE INDEX CONCURRENTLY`.

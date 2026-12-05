# MayBee

MayBee is an order-book prediction market, inspired by prediction markets like Kalshi. People trade YES and NO contracts on questions such as "Will the Fed raise rates on December 9?". A contract pays $1.00 if its side wins and nothing if it loses, so its price in cents reads as the market's chance: YES at 34¢ means about 34%.

All money is demo money. You add it from the wallet and it can't be withdrawn.

![The MayBee markets page](docs/screenshots/markets.png)

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [How matching works](#how-matching-works)
- [The ledger and its invariants](#the-ledger-and-its-invariants)
- [Concurrency](#concurrency)
- [Run it locally](#run-it-locally)
- [Tests](#tests)
- [Deploy](#deploy)
- [API reference](#api-reference)
- [Screenshots](#screenshots)
- [Project layout](#project-layout)

## Features

**Trading**
- Limit orders to buy or sell YES or NO at 1¢ to 99¢, with partial fills and price-then-time priority.
- Two ways an order can match: a **transfer** (a buyer meets a seller) and a **mint** (a YES buyer meets a NO buyer and a new pair of contracts is created).
- Trades run at the resting order's price. If you bid more than that, the difference comes back to you at once.
- Your own resting orders are skipped, so you never trade with yourself.
- **Split** $1.00 into 1 YES + 1 NO, and **merge** a pair back into $1.00.
- Cancel an open order and get back what it held.
- An admin **resolves** a market YES or NO. Its open orders are cancelled, then every winning contract pays $1.00.

**Money you can trust**
- All money is integer cents. There are no floats anywhere.
- An append-only, double-entry ledger records every cent.
- Six invariant checks prove the books balance. They run after every test and on the admin page.
- Each market's row is locked while its orders change, so two orders can't match the same contracts. Deadlocks are retried, and a long lock wait answers 503 instead of hanging.

**API hardening**
- Zod validates every request and the environment at startup.
- Rate limits on sign-up and sign-in, per IP and per email.
- Sign-in takes the same time whether or not the email exists.
- An optional `Idempotency-Key` header on order placement, so a retried request never places a second order.
- One JSON error shape everywhere: `{ error, details? }`.

**Web app**
- Markets by topic (Elections, Sports, Crypto, … plus Trending by 7-day volume) and by status.
- A market page with a YES price chart, the order book, recent trades, your position and open orders, and an order form. Before you submit, the form shows the cost and whether the order fills now or rests in the book. The page refreshes every 2.5 seconds.
- Portfolio, wallet (ledger history and demo funds) and an admin page (create, resolve, reconcile).
- Works on phones: the page links move to a tab bar along the bottom of the screen.
- The browser never sees the login token (see [Architecture](#architecture)).

## Tech stack

| Part | Built with |
| --- | --- |
| API | [Bun](https://bun.sh), Express 5, raw SQL with `pg` (no ORM), Zod 4, `jsonwebtoken`, argon2 passwords via `Bun.password` |
| Database | PostgreSQL: a local Postgres, or [Neon](https://neon.tech) serverless Postgres. Only the `DATABASE_URL` changes. |
| Web app | Next.js 16 (App Router, Server Actions), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, Recharts, SWR |
| Tests | `bun test` integration tests against a real Postgres |

## Architecture

```mermaid
flowchart LR
    browser["Browser"]

    subgraph web["frontend/ · Next.js, port 3000"]
        pages["Pages and Server Actions"]
        live["Route handler<br/>/api/markets/[id]/live"]
    end

    subgraph api["backend/ · Express 5 on Bun, port 4000"]
        routes["Routes → auth → Zod → controllers"]
        engine["Matching engine<br/>POST /api/v1/orders"]
    end

    db[("PostgreSQL<br/>local or Neon")]

    browser -- "pages, form posts,<br/>httpOnly session cookie" --> pages
    browser -- "polls every 2.5 s" --> live
    pages -- "REST, Authorization: Bearer JWT" --> routes
    live -- "market, book, trades,<br/>my orders and holdings" --> routes
    routes --> engine
    engine -- "one transaction per write,<br/>market row locked FOR UPDATE" --> db
    routes -- "reads" --> db
```

**The web app is a backend-for-frontend.** Sign-in and sign-up are Server Actions. They call the API and keep its JWT in an httpOnly cookie, which page scripts can't read. Every API call then goes from the Next.js server to Express with `Authorization: Bearer <token>`. The browser only talks to Next.js, so there's no CORS setup, and a cross-site script can't steal the token. Signed-in pages check the token with the API on the server before they render.

**Every write endpoint follows the same steps:** check auth, validate the input (400), `BEGIN`, lock the market row, run the checks (each failure is an `HttpError` with its status), do the writes, `COMMIT`, respond. Any error rolls the whole transaction back.

## How matching works

There are four kinds of orders: BUY YES, SELL YES, BUY NO and SELL NO. Prices are whole cents from 1 to 99. One YES plus one NO always pays exactly 100¢, so **a bid for NO at x¢ is an offer of YES at (100 − x)¢**.

When a BUY YES at price p arrives, it can match two kinds of resting orders:

| Match | Against | What happens | Contracts |
| --- | --- | --- | --- |
| **Transfer** | a SELL YES at ≤ p | The seller's YES moves to the buyer, and the buyer's cents move to the seller. | No new contracts |
| **Mint** | a BUY NO at ≥ 100 − p | The two buyers pay 100¢ between them, and a new YES + NO pair is created: YES to one, NO to the other. | `total_issued` goes up by one per pair |

(BUY NO is the mirror image.) A SELL only matches BUYs on its own side. SELL YES against SELL NO, which would destroy a pair, is out of scope: a holder of both can **merge** instead.

The rules for a fill:

1. **Best price first, then oldest first.** The engine collects both kinds of candidates and sorts them by what each costs the buyer.
2. **Trades run at the maker's price.** The maker is the resting order, and the taker is the order that just arrived.
3. **Price improvement is refunded.** A BUY locks `price × quantity` when it's placed. If it fills cheaper than its limit, the difference moves from locked back to available right away.
4. **Self-trades are skipped.** Your own resting orders aren't candidates.
5. **Whatever doesn't fill rests in the book** at the order's limit price.

### A worked example

The YES side of a market has two resting orders:

- Bob: **BUY NO 5 @ 60¢**. As a YES offer, that's 5 YES at 100 − 60 = **40¢** (a mint).
- Carol: **SELL YES 3 @ 42¢** (a transfer).

Alice sends **BUY YES 6 @ 45¢**. She locks 6 × 45¢ = $2.70.

| Step | Match | Price Alice pays | Alice's refund | Other side |
| --- | --- | --- | --- | --- |
| 1 | 5 contracts against Bob (mint, 40¢ is cheapest) | 5 × 40¢ = $2.00 | 5 × 5¢ = $0.25 | Bob pays 5 × 60¢ = $3.00 from his held money and gets 5 NO. 5 new pairs exist, and the market now holds 5 × $1.00 = $5.00. |
| 2 | 1 contract against Carol (transfer at 42¢) | 1 × 42¢ = $0.42 | 1 × 3¢ = $0.03 | Carol gets $0.42, and her order has 2 left. |

Alice's order is **filled**: 6 YES for $2.42, and $0.28 came back as price improvement. Her ledger for this order is: lock pair (−$2.70 available, +$2.70 held), trade −$2.00 held, refund pair ($0.25), trade −$0.42 held, refund pair ($0.03). Her held money is back to $0.00.

If the market resolves **YES**, Alice is paid 6 × $1.00 = $6.00. If it resolves **NO**, Bob is paid 5 × $1.00 = $5.00, exactly the $5.00 the mint put into the market.

## The ledger and its invariants

Cash and contracts are stored apart:

- **Cash** lives in `users.available_balance` and `users.locked_balance` ("held for orders"). Every change is recorded in `wallet_events`, an append-only ledger where `amount` can never be 0.
- **Contracts** live in `stock_balance` (`available_qty` and `locked_qty` per user, market and side), and every trade is a row in `fills`.

The ledger is double-entry:

| Event | Ledger rows |
| --- | --- |
| Money moves between your own pockets: `lock` (place a BUY), `refund` (price improvement), `cancel` | A **pair** that sums to 0: one row on `available`, one on `locked` |
| Money enters or leaves you: `onramp`, `split`, `merge`, `trade`, `payout` | **One** row |
| A SELL order locks contracts | **No** ledger row (contracts aren't cash) |

Six checks prove nothing was lost or made up. They run in a single `REPEATABLE READ` snapshot, so a trade in the middle can't make them disagree:

| # | Check | What it means |
| --- | --- | --- |
| 1 | `ledger_matches_balances` | For each user, the `available` rows sum to `available_balance` and the `locked` rows sum to `locked_balance`. |
| 2 | `contracts_match_issued` | For each market, total YES held = total NO held = `total_issued`. |
| 3 | `money_is_conserved` | All users' cash + 100¢ × `total_issued` of unresolved markets = all money ever added. |
| 4 | `payouts_match_issued` | For each resolved market, its payout rows sum to 100¢ × `total_issued`. |
| 5 | `locked_money_matches_open_buys` | Each user's held cash = Σ remaining × price over their open BUY orders. |
| 6 | `locked_contracts_match_open_sells` | Each user's held contracts per market and side = Σ remaining over their open SELL orders. |

The tests run them after every test, `GET /api/v1/admin/reconcile` runs them on demand, and the admin page shows the result.

## Concurrency

- **One lock per market.** createOrder, split, merge, cancel and resolve all start with `SELECT … FROM markets WHERE id = $1 FOR UPDATE` inside their transaction. Two orders on one market run one after the other, so they can't both take the last contract. Different markets still trade in parallel.
- **A bounded wait.** That lock sets a transaction-local `lock_timeout` (5 s by default, `LOCK_TIMEOUT_MS`). If the wait runs out, the request is rolled back and answers `503`.
- **Deadlock retry.** Two orders on different markets can still lock the same two users in opposite order, and Postgres then kills one of them (`40P01`). The whole request reruns, up to 3 tries, after a short random pause.
- **Works through a pooler.** Neon's pooled endpoint runs PgBouncer in transaction mode, so the timeout is set with `set_config(..., true)` (the same as `SET LOCAL`), never a session-wide `SET`.
- **Tested.** Race tests fire requests at the same time with `Promise.all` and check the invariants after each:
  - two buyers against one contract: exactly one fills
  - a cancel racing a fill of the same order: exactly one wins
  - a resolve racing new orders
  - crossed orders on two markets: the deadlock is retried
  - many orders at once on one market

## Run it locally

You need [Bun](https://bun.sh) 1.2 or newer and PostgreSQL (developed on Postgres 18 and Neon). The commands below work in PowerShell and in a Unix shell.

### 1. Databases

Create two databases: one for the app and one only for tests. With Postgres in Docker, that's:

```powershell
docker run -d --name maybee-pg -e POSTGRES_USER=maybee -e POSTGRES_PASSWORD=<choose-one> -p 5432:5432 postgres:18
docker exec maybee-pg createdb -U maybee maybee_dev
docker exec maybee-pg createdb -U maybee maybee_test
```

Neon works too: create two databases and use their connection strings, which end in `?sslmode=require`.

### 2. The API (`backend/`)

```powershell
cd backend
bun install
cp .env.example .env
```

Fill in `backend/.env`:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | e.g. `postgres://maybee:<password>@localhost:5432/maybee_dev` |
| `TEST_DATABASE_URL` | the same, ending in `/maybee_test`. Tests refuse to run if it's missing or the same database as `DATABASE_URL`. |
| `PORT` | `4000` (keep it off 3000, where the web app runs) |
| `JWT_SECRET` | 32+ random characters: `bun -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `TRUST_PROXY`, `LOCK_TIMEOUT_MS`, `SEED_ADMIN_PASSWORD` | optional, described in `.env.example` |

Then create the tables and start the API:

```powershell
bun run db:migrate
bun run dev
```

`db:migrate` applies `src/db/schema.sql`, then each file in `src/db/migrations/` once, recording them in a `schema_migrations` table. It's safe to run again.

**Demo data (optional).** `bun run db:seed` fills an empty database with an admin, 12 traders (password `maybee-demo`) and 31 markets on real questions, with trade history and live order books. It refuses a database that already has users unless you pass `--force`. The admin password is printed once; set `SEED_ADMIN_PASSWORD` to choose it.

### 3. The web app (`frontend/`)

```powershell
cd frontend
bun install
cp .env.example .env.local
bun run dev
```

`.env.local` needs `API_URL=http://localhost:4000`. Open http://localhost:3000.

To make yourself an admin, sign up, then set your role in SQL: `UPDATE users SET role = 'admin' WHERE email = '<you>';`.

## Tests

```powershell
cd backend
bun run db:migrate:test
bun test
```

179 integration tests in 13 files run the real app against `TEST_DATABASE_URL`. They empty the tables before each test and run all six invariant checks after it. They cover:

- sign-up and sign-in, onramp, split and merge
- transfers, mints at prices that aren't 50/50, partial fills, price-improvement refunds, self-trade skipping, and a SELL into resting BUYs
- cancel, and resolve with payouts
- the read endpoints and the reconcile endpoint
- races, rate limits, idempotency keys, env validation and the seed script
- every error case: insufficient balance or contracts, expired and resolved markets, someone else's order, and bad input

`bun run typecheck` type-checks the backend's JavaScript through its JSDoc types. The web app has its own checks:

```powershell
cd frontend
bun run lint
bunx tsc --noEmit
bun run build
```

## Deploy

The live setup runs on free plans, all in Singapore next to the database: the database on Neon, the API on Render, and the web app on Vercel. [`render.yaml`](render.yaml) describes the API service and [`frontend/vercel.json`](frontend/vercel.json) pins the web app's region. The step-by-step guide, including the accounts you need and how to load the demo data, is in [docs/deploy.md](docs/deploy.md).

## API reference

All endpoints are under `/api/v1`. Bodies are JSON, and amounts and prices are integer cents. "Auth" means `Authorization: Bearer <token>` from sign-in, and "Admin" means the token's user has the admin role.

### Auth

| Method | Path | Auth | Body | Returns |
| --- | --- | --- | --- | --- |
| POST | `/auth/signup` | | `{ name, email, password }` | `201 { user }`, `409` if the email is taken |
| POST | `/auth/signin` | | `{ email, password }` | `200 { token }` (valid 1 day), `401` |

### Me

| Method | Path | Auth | Input | Returns |
| --- | --- | --- | --- | --- |
| GET | `/user/profile` | Auth | | `{ user }` with balances |
| POST | `/user/onramp` | Auth | `{ amount }`, at most 1,000,000 ($10,000) | `{ available_balance, amount }` |
| GET | `/user/transactions` | Auth | | `{ transactions }`: my ledger rows, newest first |
| GET | `/user/fills` | Auth | `?market_id=&limit=` | `{ fills }` |
| GET | `/user/portfolio` | Auth | | `{ balances, positions }`, with each position's market status and payout |

### Markets

| Method | Path | Auth | Input | Returns |
| --- | --- | --- | --- | --- |
| GET | `/markets` | | `?status=open\|expired\|resolved&category=<slug>&sort=newest\|trending` | `{ markets }` with best prices, last YES price and volume |
| GET | `/markets/categories` | | | `{ categories }`: slug, label and number of open markets |
| GET | `/markets/:id` | | | `{ market }` |
| GET | `/markets/:id/orderbook` | | | `{ yes: { bids, asks }, no: { bids, asks }, best }`. `best.buy_yes` = min(lowest SELL YES, 100 − highest BUY NO), and the same for NO. |
| GET | `/markets/:id/trades` | | `?limit=` | `{ trades }`: YES price, quantity and time |
| POST | `/markets` | Admin | `{ title, expiry, categories }` (1 to 3) | `201 { market }` |
| POST | `/markets/:id/split` | Auth | `{ quantity }` | pays 100¢ × quantity for that many YES + NO |
| POST | `/markets/:id/merge` | Auth | `{ quantity }` | returns 1 YES + 1 NO per unit for 100¢ each |
| POST | `/markets/:id/resolve` | Admin | `{ outcome: "yes" \| "no" }` | `{ market, cancelled_orders, payouts, total_paid }`, `409` if already resolved |

### Orders

| Method | Path | Auth | Input | Returns |
| --- | --- | --- | --- | --- |
| POST | `/orders` | Auth | `{ market_id, side, order_type, price, quantity }`, optional `Idempotency-Key` header | `201 { order, fills }` |
| GET | `/orders` | Auth | `?market_id=&status=open,partially_filled&limit=` | `{ orders }`, newest first |
| POST | `/orders/:id/cancel` | Auth | | `{ order }`. Someone else's order answers `404`, so order ids can't be probed. |

### Admin

| Method | Path | Auth | Returns |
| --- | --- | --- | --- |
| GET | `/admin/reconcile` | Admin | `{ ok, checked_at, checks }`: each check's `name`, `description`, `ok` and the `violations` (rows) that break it. Always `200`: a failing check is a finding, not a failed request. |

`GET /health` answers `{ message: "OK" }`.

### Errors

Every error is `{ error, details? }`:

| Status | When |
| --- | --- |
| 400 | Validation failed (`details: [{ field, error }]`), or a rule such as "Insufficient balance" or "Market has expired" |
| 401 | Missing, invalid or expired token, or a wrong password |
| 403 | Not an admin |
| 404 | No such market or order (or not yours) |
| 409 | Email already registered, or market already resolved |
| 422 | An `Idempotency-Key` reused for a different order |
| 429 | Too many sign-up or sign-in attempts (with `Retry-After`) |
| 503 | The market stayed locked too long. Nothing was written, so it's safe to retry. |

## Screenshots

| | |
| --- | --- |
| ![Landing page](docs/screenshots/landing.png) | ![Markets](docs/screenshots/markets.png) |
| **Landing page** at `/` | **Markets** by topic and status |
| ![A market](docs/screenshots/market.png) | ![Portfolio](docs/screenshots/portfolio.png) |
| **A market**: chart, order book, order form with preview, trades, position | **Portfolio**: balances, positions, orders and fills |
| ![Wallet](docs/screenshots/wallet.png) | ![Admin](docs/screenshots/admin.png) |
| **Wallet**: demo funds and the ledger | **Admin**: create, resolve and reconcile |

<img src="docs/screenshots/market-phone.png" alt="A market on a phone" width="260">

## Project layout

```text
backend/
  src/
    index.js            startup: env check, database check, listen
    app.js              Express app, routes, JSON errors
    routes/             URL → middleware → controller
    controller/         one function per endpoint (createOrder holds the matching engine)
    services/           shared SQL: market lock and summaries, cancelling orders, idempotency
    schema/             Zod schemas for every input
    db/                 pool, schema.sql, migrations/, invariant checks
    middleware/         requireAuth, adminCheck, rate limit
    utils/              HttpError, deadlock retry, validation errors
  scripts/              migrate.js, seed.js
  tests/                integration tests and the reconcile helper
frontend/
  public/landing.html   the landing page at /, with its design kit in public/assets/
  src/app/(app)/        markets, a market, portfolio, wallet, admin
  src/app/(auth)/       sign in and sign up
  src/actions/          Server Actions that call the API
  src/lib/              API client, session, order preview, formatting
  src/components/       UI, including the market page parts
```

## License

A portfolio project. MayBee isn't affiliated with Kalshi or any other prediction market, and it handles no real money.

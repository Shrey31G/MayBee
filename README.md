# MayBee

MayBee is an order-book prediction market, inspired by prediction markets like Kalshi. You trade YES and NO contracts on a question. Each contract pays 100¢ if its side wins and 0¢ if it loses.

> This is a short placeholder. A full README (features, how matching works, ledger design, API reference, screenshots) is coming.

## Repository layout

| Folder      | What it is                                                                 |
| ----------- | -------------------------------------------------------------------------- |
| `backend/`  | The API: Bun, Express 5, raw SQL on Postgres with `pg`, and Zod validation. |
| `frontend/` | The web app (Next.js). Coming soon.                                         |

## Run the backend locally

You need [Bun](https://bun.sh) and a Postgres database.

```powershell
cd backend
bun install
Copy-Item .env.example .env   # then fill in DATABASE_URL, TEST_DATABASE_URL, PORT and JWT_SECRET
bun run db:migrate
bun run dev
```

`DATABASE_URL` is a standard Postgres connection string. It can point to a local Postgres or to a hosted one such as Neon (`?sslmode=require`). Switching between them only means changing that value.

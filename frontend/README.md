# MayBee frontend

The web app for MayBee: Next.js (App Router), TypeScript, Tailwind, shadcn/ui and Recharts.

## Run it

The API must be running first (see `../backend`, port 4000 by default).

```powershell
Copy-Item .env.example .env.local
bun install
bun run dev
```

Open http://localhost:3000.

| Variable | What it is |
| --- | --- |
| `API_URL` | Where the Express API runs, e.g. `http://localhost:4000`. Read only on the server. |

## How it talks to the API

The browser never sees the JWT. Sign-in and sign-up are Server Actions that call the API and keep the token in an httpOnly cookie. Pages and actions call the API from the Next.js server with `Authorization: Bearer <token>` (`src/lib/api.ts`), so no CORS is needed. `src/proxy.ts` sends signed-out visitors to the sign-in page.

## Where things are

- `public/landing.html`, `how-it-works.html`, `ledger.html`, `faq.html`: the static pages at `/`, `/how-it-works`, `/ledger` and `/faq`, built with their own design kit in `public/assets/`. They share `landing.css`, and `site-session.js` swaps their sign-up buttons for "Go to markets" when you're signed in.
- `src/app/(app)/`: markets, a market's page, portfolio, wallet and admin
- `src/app/(auth)/`: sign in and sign up
- `src/actions/`: Server Actions (auth, trading, wallet, admin)
- `src/lib/book.ts`: the order preview (cost, and whether an order fills now or rests)
- `src/app/api/markets/[id]/live/`: the route the market page polls for its book and trades

## Checks

```powershell
bun run lint
bunx tsc --noEmit
bun run build
```

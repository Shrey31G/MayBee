# Deploying MayBee

MayBee goes live as three pieces, each on a free plan:

| Piece | Where | Why there |
| --- | --- | --- |
| Database | [Neon](https://neon.tech) | Already in use for development. |
| API (`backend/`) | [Render](https://render.com) | Runs Bun natively and keeps a normal long-running server. |
| Web app (`frontend/`) | [Vercel](https://vercel.com) | Made by the Next.js team. |

All three run in **Singapore**, next to the Neon database. Every page makes several API calls and every API call makes database queries, so keeping them close keeps pages fast.

**The one catch of free hosting:** Render's free plan puts the API to sleep after 15 minutes without visitors. The next visitor waits up to about a minute while it wakes up. The landing page is static, so it loads instantly; the markets pages wait for the API. A paid Render plan (Settings > Instance Type) never sleeps and needs no other change.

## Accounts you need

- **GitHub**: you have it. Render and Vercel deploy from your GitHub repository.
- **Neon**: you have it.
- **Render**: sign up at render.com with "Continue with GitHub".
- **Vercel**: sign up at vercel.com with "Continue with GitHub" (the free Hobby plan).

## 1. Put the code on GitHub

Render and Vercel read the code from GitHub, so push it:

```powershell
cd C:\Users\shrey\MayBee
git push origin main
```

`CLAUDE.md`, `notes/` and every `.env` file are git-ignored, so none of them are uploaded.

## 2. Make a production database on Neon

Keep the live site's data apart from your development data:

1. Open the Neon console and the project you use for MayBee development.
2. Go to **Databases** and click **New Database**. Name it `maybee_prod`.
3. Click **Connect**, choose the `maybee_prod` database, make sure **Connection pooling** is on, and copy the connection string. It ends in `?sslmode=require`.

Keep this string private. You'll paste it in two places: once in your terminal (step 3) and once into Render (step 4).

## 3. Create the tables and the demo data (once, from your PC)

Open a **new** PowerShell window, so nothing here leaks into your normal work, and run:

```powershell
cd C:\Users\shrey\MayBee\backend
$env:DATABASE_URL = "<paste the maybee_prod connection string>"
$env:SEED_ADMIN_PASSWORD = "<choose a strong admin password>"
bun run db:migrate
bun run db:seed
```

- A variable set like this wins over the one in your `.env`, so these commands use the production database. Your `.env` file isn't changed.
- `db:migrate` creates the tables.
- `db:seed` adds the admin, 12 traders (password `maybee-demo`) and 31 markets with trade history. It should end with `Invariants: all passing`.
- The admin account is `admin@example.com` with the password you chose. Keep it in `notes/demo-accounts.md`, which never leaves your PC.

**Then close this PowerShell window.** That forgets the production string, so your normal `bun run dev` keeps using your development database.

## 4. Deploy the API on Render

1. In Render, click **New** > **Blueprint**.
2. Connect your GitHub account if asked, and pick the **MayBee** repository.
3. Render reads [`render.yaml`](../render.yaml) and shows one web service, `maybee-api`. It asks for one value:
   - **DATABASE_URL**: paste the `maybee_prod` connection string.
4. Click **Apply** (or **Deploy Blueprint**). The first build takes a few minutes.

`render.yaml` sets everything else for you:

| Setting | Value |
| --- | --- |
| Root directory | `backend` |
| Build command | `bun install --frozen-lockfile && bun run db:migrate` |
| Start command | `bun src/index.js` |
| Region, plan | Singapore, Free |
| Health check | `/health` |
| `JWT_SECRET` | a random secret Render generates |
| `NODE_ENV` | `production` |
| `BUN_VERSION` | `1.4.4`, the version the project is tested on |
| `PORT` | set by Render itself, nothing to add |

The build command runs the migrations on every deploy. That's safe: each migration file runs only once, so a future migration you add is applied automatically the next time you push.

**Check that it's live.** When the service says **Live**, copy its address from the top of the page (like `https://maybee-api-xxxx.onrender.com`) and open these in your browser:

- `https://<your-api>.onrender.com/health` shows `{"message":"OK"}`
- `https://<your-api>.onrender.com/api/v1/markets` shows the seeded markets as JSON

If the build fails at `db:migrate`, the `DATABASE_URL` is wrong: fix it under the service's **Environment** tab, then click **Manual Deploy**.

## 5. Deploy the web app on Vercel

1. In Vercel, click **Add New** > **Project** and import the **MayBee** repository.
2. Next to **Root Directory**, click **Edit** and choose `frontend`. Vercel then detects Next.js and Bun by itself.
3. Open **Environment Variables** and add one:
   - **Name:** `API_URL`
   - **Value:** your Render address, like `https://maybee-api-xxxx.onrender.com` (no `/` at the end)
4. Click **Deploy**.

[`frontend/vercel.json`](../frontend/vercel.json) runs the web app's server code in Singapore (`sin1`), next to the API. The free plan allows one region, and this is it.

**Check that it's live.** Open the address Vercel gives you (like `https://maybee-xxxx.vercel.app`):

1. The landing page appears at once.
2. Click **See the markets**. The markets list appears; if the API was asleep, wait up to a minute.
3. Sign in as `asha@example.com` / `maybee-demo`, open a market, place a small order and cancel it.
4. Sign out, sign in as the admin, open **Admin**: every reconcile check says **Passes**.

## After that

- **Updates:** every `git push origin main` redeploys both automatically. Render runs any new migrations in its build.
- **Stale markets:** the seeded markets close on their real dates, so over the months more of them show "Awaiting result". As the admin, resolve the ones whose results are known and create new ones from the Admin page.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "The MayBee API can't be reached right now" on Vercel | Check `API_URL` in Vercel (Settings > Environment Variables): the exact Render address, with `https://` and no `/` at the end. After changing it, redeploy (Deployments > ⋯ > Redeploy). |
| The first page after a while takes almost a minute | That's Render's free plan waking up. It's fast again once awake. |
| Render's logs say `Invalid environment variables` | The message names the variable. Fix it under the service's **Environment** tab. |
| You can't sign in on the live site | Check the account exists in `maybee_prod`. The seed's accounts are only in the database it ran against. |

## A note on rate limits

Sign-up and sign-in are rate-limited per IP address and per email. On this setup the API sits behind Vercel and Render's own proxies, and Render doesn't document how many proxy hops it adds. Trusting the wrong number of hops would let a visitor fake their IP to dodge the limit, so the API trusts none (`TRUST_PROXY` is left unset).

The result: the per-IP limit counts all visitors together (20 sign-ins or sign-ups a minute in total), while the per-email limit still protects each account. That's fine for a demo. A busier site would have the web server pass the visitor's IP in its own header, signed with a secret shared with the API.

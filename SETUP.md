# AirVane Business — deploy & connect the real backend

The business site (`business.airvane.space`) is a **Cloudflare Pages** project with
**Pages Functions** (the API) and a **D1** database (storage). It is fully isolated
from the main store / order / auth backend. No secrets live in the repo.

## 0. Turn off GitHub Pages for this repo
This repo previously had a `CNAME` (GitHub Pages). GitHub Pages is static-only and
cannot run the backend, so we use Cloudflare Pages instead. In GitHub:
**Repo → Settings → Pages → Build and deployment → Source: None.** (The `CNAME`
file has been removed so GitHub Pages no longer claims `business.airvane.space`.)

## 1. Create the Pages project
Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git** →
pick the **`business`** repo.

Build settings:
- **Framework preset:** None
- **Build command:** *(empty)*
- **Build output directory:** `/` *(repo root)*
- **Root directory:** `/` *(leave default)*

Deploy once. You get a `*.pages.dev` URL.

## 2. Create the D1 database and bind it
Dashboard → **Storage & Databases → D1 → Create database**, name it `airvane_business`.

Then bind it to the Pages project:
**Your Pages project → Settings → Functions → D1 database bindings → Add binding**
- **Variable name:** `DB`  ← must be exactly `DB`
- **D1 database:** `airvane_business`

(The tables create themselves on first request — no migration needed. To pre-create
them you may run `wrangler d1 execute airvane_business --remote --file business/schema.sql`.)

## 3. Set the admin secret
Dashboard → **Pages project → Settings → Environment variables → Production**
- **Variable name:** `ADMIN_TOKEN`
- **Value:** a long random secret (e.g. run `openssl rand -base64 24`)
- Mark it **Encrypt** (secret).

The admin panel (`/admin`) will ask for this token once and keep it for the session.
If `ADMIN_TOKEN` is not set, all admin endpoints stay **locked** (fail-closed).

## 4. (Optional) Turnstile bot protection on the form
1. Dashboard → **Turnstile → Add site** (domain `business.airvane.space`). Copy the
   **Site key** and **Secret key**.
2. Set Pages env var `TURNSTILE_SECRET` = the secret key (Encrypt).
3. In `business/business.js` set `AVB.TURNSTILE_SITEKEY = '<your site key>';`
4. Redeploy. The form then requires a Turnstile token and the server verifies it.

If you skip this, the form is still protected by server-side validation, a honeypot
field and per-IP rate limiting (max 5 submissions/hour/IP).

## 5. Custom domain
Pages project → **Custom domains → Set up a domain → `business.airvane.space`**.
Cloudflare adds the DNS record automatically.

## API (all same-origin, served by Pages Functions)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/business/register` | public | Submit an application → `{ ref, status }` |
| GET | `/api/business/status?ref=` | public | Public status (no PII) |
| GET | `/api/admin/applications` | `X-Admin-Token` | List + counts |
| POST | `/api/admin/decision` | `X-Admin-Token` | `{ ref, status }` → approve/reject/pending |

The main `airvane.space` worker is untouched and deploys independently.

# AirVane Business — deploy guide

`business.airvane.space` is a single-purpose **seller registration form**. A company
submits its details; the application is saved to a **company list** that your team
reviews and manages inside the main AirVane admin. There is no admin or status screen
in this site — product management stays in AirVane.

The site is split in two:

1. **Frontend** (this repo) → **GitHub Pages**. Live now.
2. **Submit API + database** → added later (GitHub Pages cannot run server code).

Until the API is connected the form runs in **preview mode**: it validates and looks
live, but does not save yet (the page says so clearly).

---

## Part 1 — Publish the frontend on GitHub Pages (now)

1. In GitHub: **this repo → Settings → Pages**.
2. **Build and deployment → Source: Deploy from a branch.**
3. **Branch: `main` / folder: `/ (root)` → Save.**
4. **Custom domain:** `business.airvane.space` (the `CNAME` file already sets this).
   Wait for the DNS check to go green, then tick **Enforce HTTPS**.

Live at `https://business.airvane.space`. The backend code in `functions/` stays in
the repo but is **not** published (see `_config.yml`).

---

## Part 2 — Connect the submit API (later)

GitHub Pages is static, so the registration API runs on a small **Cloudflare Worker +
D1** on its own subdomain (e.g. `biz-api.airvane.space`). The function code already
lives in `functions/api/business/register.js` and is ready.

When you want it live:
1. Deploy the API worker (Cloudflare Worker + a D1 database bound as `DB`). CORS is
   locked to `https://business.airvane.space`.
2. In `business.js` set:
   ```js
   AVB.API_BASE = 'https://biz-api.airvane.space';
   ```
3. Commit + push. The preview notice disappears and the form saves to D1.

### The company list
Each submission is a row in the D1 `businesses` table (`schema.sql`; the table also
self-creates on first request). That table **is** the company list — read it from
your AirVane admin to review new sellers. No separate admin screen is deployed here.

Only endpoint:
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/business/register` | public | Submit company details → `{ ref }` |

Security built in: server-side validation, honeypot, per-IP rate limit, optional
Turnstile, crypto reference IDs. No secrets in the repo.

# AirVane Business — deploy guide

The business site (`business.airvane.space`) is split in two:

1. **Frontend** (this repo) → **GitHub Pages**. Live now.
2. **Backend API + database** → added later (GitHub Pages cannot run server code).

Until the backend is connected the site runs in **preview mode**: every page works
and the form validates, but submissions are not saved yet (the UI says so clearly).

---

## Part 1 — Publish the frontend on GitHub Pages (now)

1. Push is already done. In GitHub: **this repo → Settings → Pages**.
2. **Build and deployment → Source: Deploy from a branch.**
3. **Branch: `main` / folder: `/ (root)` → Save.**
4. **Custom domain:** `business.airvane.space` (the `CNAME` file already sets this).
   Wait for the DNS check to go green, then tick **Enforce HTTPS**.

That's it — `https://business.airvane.space` is live. `register`, `status` and
`admin` pages all load. The backend code in `functions/` stays in the repo but is
**not** published (see `_config.yml`).

---

## Part 2 — Connect the real backend (later)

GitHub Pages is static, so the API (register / status / admin + database) runs on a
small **Cloudflare Worker + D1**, on its own subdomain (e.g. `biz-api.airvane.space`).
The function code for it already lives in `functions/` and is ready.

When you want it live:
1. Deploy the API worker (Cloudflare Worker + a D1 database bound as `DB`, and an
   `ADMIN_TOKEN` secret). CORS is locked to `https://business.airvane.space`.
2. In `business.js` set:
   ```js
   AVB.API_BASE = 'https://biz-api.airvane.space';
   ```
3. Commit + push. GitHub Pages redeploys and the site is fully live — the preview
   notices disappear, the form saves, status tracking and the admin panel work.

Say the word and this part gets wired up and tested end-to-end.

## API contract (for the backend)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/business/register` | public | Submit → `{ ref, status }` |
| GET | `/api/business/status?ref=` | public | Public status (no PII) |
| GET | `/api/admin/applications` | `X-Admin-Token` | List + counts |
| POST | `/api/admin/decision` | `X-Admin-Token` | `{ ref, status }` |

Security already built in: server-side validation, honeypot, per-IP rate limit,
optional Turnstile, constant-time admin-token check (fail-closed), crypto reference
IDs. No secrets in the repo. `schema.sql` is the D1 table (also self-creating).

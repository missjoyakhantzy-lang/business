/*
 * AirVane Business — shared backend helpers (Cloudflare Pages Functions).
 * Real server-side code. No secrets are stored here: D1 binding (env.DB),
 * ADMIN_TOKEN and TURNSTILE_SECRET all come from the Pages environment.
 */

export const CATEGORIES = [
  'Clothing & Apparel', 'Footwear', 'Bags & Accessories', 'Jewellery',
  'Beauty & Personal Care', 'Home & Living', 'Kids & Baby', 'Electronics',
  'Handicraft & Art', 'Other'
];

export const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
  'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman & Nicobar Islands',
  'Chandigarh', 'Dadra & Nagar Haveli and Daman & Diu', 'Delhi',
  'Jammu & Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'
];

export const REF_RE = /^AVB-[A-HJ-NP-Z2-9]{8}$/;

/* ---------- responses ---------- */
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign(
      { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      headers
    )
  });
}

export async function readBody(request, maxBytes = 450 * 1024) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len && len > maxBytes) return null;
  let text;
  try { text = await request.text(); } catch { return null; }
  if (text.length > maxBytes) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown';
}

/* ---------- sanitising + validation ---------- */
function s(v) { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }
export function clean(v, max) {
  let out = s(v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  if (max && out.length > max) out = out.slice(0, max);
  return out;
}
export function normMobile(v) {
  return s(v).replace(/[\s\-()]/g, '').replace(/^(\+?91|0)/, '');
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MOBILE_RE = /^[6-9]\d{9}$/;
const PIN_RE = /^[1-9]\d{5}$/;

export function validLogo(dataUrl) {
  if (!dataUrl) return false;
  if (!/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) return false;
  if (dataUrl.length > 400 * 1024) return false;
  return true;
}

export function validateRegistration(body) {
  const errors = {};
  const shopName = clean(body.shopName, 100);
  const ownerName = clean(body.ownerName, 80);
  const email = clean(body.email, 120).toLowerCase();
  const mobile = normMobile(body.mobile);
  const whatsapp = body.whatsapp ? normMobile(body.whatsapp) : '';
  const address = clean(body.address, 300);
  const city = clean(body.city, 60);
  const state = clean(body.state, 60);
  const pin = clean(body.pin, 6);
  const category = clean(body.category, 60);
  const description = clean(body.description, 400);
  const logo = s(body.logo);

  if (shopName.length < 2) errors.shopName = 'Enter your shop name.';
  if (ownerName.length < 2) errors.ownerName = 'Enter the owner name.';
  if (!EMAIL_RE.test(email)) errors.email = 'Enter a valid email address.';
  if (!MOBILE_RE.test(mobile)) errors.mobile = 'Enter a valid 10-digit Indian mobile number.';
  if (whatsapp && !MOBILE_RE.test(whatsapp)) errors.whatsapp = 'Enter a valid number or leave it blank.';
  if (!address) errors.address = 'Enter the shop address.';
  if (!city) errors.city = 'Enter the city.';
  if (STATES.indexOf(state) === -1) errors.state = 'Select a valid state.';
  if (!PIN_RE.test(pin)) errors.pin = 'Enter a valid 6-digit PIN code.';
  if (CATEGORIES.indexOf(category) === -1) errors.category = 'Select a valid category.';
  if (description.length < 10) errors.description = 'Add a short description (at least 10 characters).';
  if (!validLogo(logo)) errors.logo = 'Upload a valid logo image (PNG/JPG/WEBP, under ~300 KB).';

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    data: { shopName, ownerName, email, mobile, whatsapp, address, city, state, pin, category, description, logo }
  };
}

/* ---------- reference id (real, crypto-random) ---------- */
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function genRef() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 8; i++) out += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
  return 'AVB-' + out;
}

export function nowIso() { return new Date().toISOString(); }

/* ---------- constant-time token compare (hash both, compare digests) ---------- */
export async function constantTimeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b)))
  ]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0 && String(a).length === String(b).length;
}

/* ---------- Turnstile (optional bot protection) ---------- */
export async function verifyTurnstile(secret, token, ip) {
  if (!token) return false;
  try {
    const form = new FormData();
    form.append('secret', secret);
    form.append('response', token);
    if (ip && ip !== 'unknown') form.append('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    const j = await r.json();
    return !!(j && j.success);
  } catch { return false; }
}

/* ---------- schema (idempotent; self-provisions the table) ---------- */
export async function ensureSchema(db) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS businesses (
       ref TEXT PRIMARY KEY,
       shop_name TEXT NOT NULL,
       owner_name TEXT NOT NULL,
       email TEXT NOT NULL,
       mobile TEXT NOT NULL,
       whatsapp TEXT,
       address TEXT NOT NULL,
       city TEXT NOT NULL,
       state TEXT NOT NULL,
       pin TEXT NOT NULL,
       category TEXT NOT NULL,
       description TEXT NOT NULL,
       logo TEXT,
       status TEXT NOT NULL DEFAULT 'pending',
       created_at TEXT NOT NULL,
       decided_at TEXT,
       ip TEXT
     )`
  ).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_biz_status ON businesses(status)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_biz_created ON businesses(created_at)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_biz_ip ON businesses(ip, created_at)').run();
}

export function mapRow(r) {
  return {
    ref: r.ref, shopName: r.shop_name, ownerName: r.owner_name, email: r.email,
    mobile: r.mobile, whatsapp: r.whatsapp || '', address: r.address, city: r.city,
    state: r.state, pin: r.pin, category: r.category, description: r.description,
    logo: r.logo || null, status: r.status, createdAt: r.created_at, decidedAt: r.decided_at || null
  };
}

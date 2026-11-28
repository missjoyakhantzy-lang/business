import { json, readBody, clientIp, validateRegistration, genRef, nowIso, ensureSchema, verifyTurnstile } from '../../_lib.js';

const RATE_MAX = 5;          // max applications
const RATE_WINDOW_MS = 3600000; // per IP per hour

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;
  if (!db) return json({ error: 'storage_not_configured' }, 503);

  const body = await readBody(request);
  if (!body) return json({ error: 'bad_request' }, 400);

  // Honeypot: real users never fill this hidden field. Pretend success for bots.
  if (body.company) return json({ ref: genRef(), status: 'pending' }, 200);

  // Optional Turnstile bot-check (enforced only when configured).
  if (env.TURNSTILE_SECRET) {
    const ok = await verifyTurnstile(env.TURNSTILE_SECRET, body.turnstileToken, clientIp(request));
    if (!ok) return json({ error: 'captcha_failed' }, 400);
  }

  const v = validateRegistration(body);
  if (!v.ok) return json({ error: 'validation', fields: v.errors }, 422);

  await ensureSchema(db);

  const ip = clientIp(request);
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  const recent = Number(
    await db.prepare('SELECT COUNT(*) AS n FROM businesses WHERE ip = ? AND created_at > ?').bind(ip, since).first('n')
  ) || 0;
  if (recent >= RATE_MAX) return json({ error: 'rate_limited' }, 429);

  const d = v.data;
  const created = nowIso();
  for (let attempt = 0; attempt < 6; attempt++) {
    const ref = genRef();
    try {
      await db.prepare(
        `INSERT INTO businesses
         (ref, shop_name, owner_name, email, mobile, whatsapp, address, city, state, pin, category, description, logo, status, created_at, decided_at, ip)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        ref, d.shopName, d.ownerName, d.email, d.mobile, d.whatsapp, d.address,
        d.city, d.state, d.pin, d.category, d.description, d.logo, 'pending', created, null, ip
      ).run();
      return json({ ref, status: 'pending' }, 201);
    } catch (e) {
      const msg = String(e && e.message || e);
      if (/UNIQUE|PRIMARY|constraint/i.test(msg)) continue; // ref collision, retry
      return json({ error: 'server_error' }, 500);
    }
  }
  return json({ error: 'server_error' }, 500);
}

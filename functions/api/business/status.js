import { json, ensureSchema, REF_RE } from '../../_lib.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;
  if (!db) return json({ error: 'storage_not_configured' }, 503);

  const url = new URL(request.url);
  const ref = (url.searchParams.get('ref') || '').trim().toUpperCase();
  if (!REF_RE.test(ref)) return json({ error: 'not_found' }, 404);

  await ensureSchema(db);

  // Public endpoint: return only non-sensitive fields (no email/phone/address/logo).
  const row = await db.prepare(
    'SELECT ref, shop_name, category, status, created_at, decided_at FROM businesses WHERE ref = ?'
  ).bind(ref).first();

  if (!row) return json({ error: 'not_found' }, 404);

  return json({
    ref: row.ref,
    shopName: row.shop_name,
    category: row.category,
    status: row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at || null
  });
}

import { json, ensureSchema, mapRow } from '../../_lib.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB;
  if (!db) return json({ error: 'storage_not_configured' }, 503);

  await ensureSchema(db);

  const url = new URL(request.url);
  const search = (url.searchParams.get('search') || '').trim().toLowerCase().slice(0, 80);
  const category = (url.searchParams.get('category') || '').trim().slice(0, 60);
  const status = (url.searchParams.get('status') || '').trim().slice(0, 20);

  const where = [], binds = [];
  if (category) { where.push('category = ?'); binds.push(category); }
  if (['pending', 'approved', 'rejected'].indexOf(status) !== -1) { where.push('status = ?'); binds.push(status); }
  if (search) {
    where.push('(LOWER(shop_name) LIKE ? OR LOWER(owner_name) LIKE ? OR LOWER(ref) LIKE ? OR LOWER(city) LIKE ?)');
    const like = '%' + search.replace(/[%_]/g, '') + '%';
    binds.push(like, like, like, like);
  }
  let sql = 'SELECT * FROM businesses';
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY created_at DESC LIMIT 500';

  const { results } = await db.prepare(sql).bind(...binds).all();
  const applications = (results || []).map(mapRow);

  // Unfiltered counts for the stat cards.
  const cRows = (await db.prepare('SELECT status, COUNT(*) AS n FROM businesses GROUP BY status').all()).results || [];
  const counts = { total: 0, pending: 0, approved: 0, rejected: 0 };
  for (const r of cRows) {
    const n = Number(r.n) || 0;
    counts.total += n;
    if (counts[r.status] != null) counts[r.status] += n;
  }

  return json({ applications, counts });
}

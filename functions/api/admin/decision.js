import { json, readBody, ensureSchema, nowIso, REF_RE } from '../../_lib.js';

const ALLOWED = ['approved', 'rejected', 'pending'];

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB;
  if (!db) return json({ error: 'storage_not_configured' }, 503);

  const body = await readBody(request, 8 * 1024);
  if (!body) return json({ error: 'bad_request' }, 400);

  const ref = String(body.ref || '').trim().toUpperCase();
  const status = String(body.status || '').trim();
  if (!REF_RE.test(ref)) return json({ error: 'bad_ref' }, 400);
  if (ALLOWED.indexOf(status) === -1) return json({ error: 'bad_status' }, 400);

  await ensureSchema(db);

  const decidedAt = status === 'pending' ? null : nowIso();
  const res = await db.prepare('UPDATE businesses SET status = ?, decided_at = ? WHERE ref = ?')
    .bind(status, decidedAt, ref).run();

  const changes = res && res.meta ? res.meta.changes : 0;
  if (!changes) return json({ error: 'not_found' }, 404);

  return json({ ok: true, ref, status, decidedAt });
}

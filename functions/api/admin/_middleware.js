import { json, constantTimeEqual } from '../../_lib.js';

/* Protects every /api/admin/* route. Fail-closed: if no ADMIN_TOKEN is
 * configured in the Pages environment, admin endpoints stay locked. */
export async function onRequest(context) {
  const { request, env, next } = context;
  const expected = env.ADMIN_TOKEN || '';
  if (!expected) return json({ error: 'admin_not_configured' }, 503);

  const token = request.headers.get('x-admin-token') || '';
  if (!token) return json({ error: 'unauthorized' }, 401);

  const ok = await constantTimeEqual(token, expected);
  if (!ok) return json({ error: 'unauthorized' }, 401);

  return next();
}

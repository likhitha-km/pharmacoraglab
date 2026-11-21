import { many, tx } from '../db/index.js';
import { sha256, stableStringify } from '../lib/util.js';

/**
 * Append-only, hash-chained activity log. Each event's hash covers the
 * previous event's hash, so any later edit or deletion breaks the chain.
 */
let chainLock = Promise.resolve();

export function audit(ctx, action, { objectType = null, objectId = null, summary = '', details = {}, orgId } = {}) {
  const run = chainLock.then(async () => {
    const org = orgId !== undefined ? orgId : ctx?.orgId || null;
    const actor = ctx?.user?.id || null;
    const ip = ctx?.ip || null;
    await tx(async (t) => {
      const prev = (await t.query('SELECT hash FROM audit_events ORDER BY seq DESC LIMIT 1')).rows[0];
      const prevHash = prev?.hash || 'genesis';
      const createdAt = new Date().toISOString();
      const payload = stableStringify({ org, actor, action, objectType, objectId: objectId ? String(objectId) : null, summary, details, createdAt, prevHash });
      const hash = sha256(payload);
      await t.query(
        `INSERT INTO audit_events (org_id, actor_id, action, object_type, object_id, summary, details, ip, prev_hash, hash, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [org, actor, action, objectType, objectId ? String(objectId) : null, summary, JSON.stringify(details), ip, prevHash, hash, createdAt],
      );
    });
  });
  chainLock = run.catch((e) => console.error('[audit] failed to record event', e.message));
  return run;
}

/** Re-compute the chain and report the first break (if any). */
export async function verifyChain() {
  const rows = await many('SELECT * FROM audit_events ORDER BY seq ASC');
  let prevHash = 'genesis';
  for (const r of rows) {
    const payload = stableStringify({
      org: r.org_id, actor: r.actor_id, action: r.action, objectType: r.object_type, objectId: r.object_id,
      summary: r.summary, details: r.details, createdAt: new Date(r.created_at).toISOString(), prevHash,
    });
    if (r.prev_hash !== prevHash || sha256(payload) !== r.hash) {
      return { intact: false, checked: rows.length, brokenAt: Number(r.seq) };
    }
    prevHash = r.hash;
  }
  return { intact: true, checked: rows.length };
}

export async function recentActivity(orgId, { objectType, objectId, limit = 50, before } = {}) {
  const params = [orgId];
  let where = 'a.org_id = $1';
  if (objectType) { params.push(objectType); where += ` AND a.object_type = $${params.length}`; }
  if (objectId) { params.push(String(objectId)); where += ` AND a.object_id = $${params.length}`; }
  if (before) { params.push(before); where += ` AND a.seq < $${params.length}`; }
  params.push(Math.min(Number(limit) || 50, 500));
  return many(
    `SELECT a.seq, a.action, a.object_type, a.object_id, a.summary, a.details, a.created_at, a.ip, u.name AS actor_name, u.email AS actor_email
     FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
     WHERE ${where} ORDER BY a.seq DESC LIMIT $${params.length}`, params,
  );
}

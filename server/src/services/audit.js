import { has, visibleInvestigationsSql } from '../permissions/index.js';
import { many, tx } from '../db/index.js';
import { sha256, stableStringify } from '../lib/util.js';

/**
 * Append-only, hash-chained activity log. Each event's hash covers the
 * previous event's hash, so any later edit or deletion breaks the chain.
 */
let chainLock = Promise.resolve();

export function audit(ctx, action, { objectType = null, objectId = null, summary = '', details = {}, orgId } = {}) {
  // Seal exactly what is stored: dates become text, undefined values are dropped.
  const stored = JSON.parse(JSON.stringify(details ?? {}));
  const run = chainLock.then(async () => {
    const org = orgId !== undefined ? orgId : ctx?.orgId || null;
    const actor = ctx?.user?.id || null;
    const ip = ctx?.ip || null;
    await tx(async (t) => {
      const prev = (await t.query('SELECT hash FROM audit_events ORDER BY seq DESC LIMIT 1')).rows[0];
      const prevHash = prev?.hash || 'genesis';
      const createdAt = new Date().toISOString();
      const payload = stableStringify({ org, actor, action, objectType, objectId: objectId ? String(objectId) : null, summary, details: stored, createdAt, prevHash });
      const hash = sha256(payload);
      await t.query(
        `INSERT INTO audit_events (org_id, actor_id, action, object_type, object_id, summary, details, ip, prev_hash, hash, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [org, actor, action, objectType, objectId ? String(objectId) : null, summary, JSON.stringify(stored), ip, prevHash, hash, createdAt],
      );
    });
  });
  chainLock = run.catch((e) => console.error('[audit] failed to record event', e.message));
  return run;
}

/** Re-compute the chain and report the first break (if any). */
// Case-data upload entries written before details were normalised were sealed with
// quality.rejectedRows present but empty (it is left out of the log on purpose), which storage drops.
// Re-create exactly that older calculation; an entry is accepted only if it reproduces the stored seal,
// so any edit still breaks the chain.
function olderUploadFormat(r) {
  if (r.action !== 'data.dataset_uploaded' || !r.details?.quality || 'rejectedRows' in r.details.quality) return null;
  return { ...r.details, quality: { ...r.details.quality, rejectedRows: undefined } };
}

/** Check one entry against the entry before it: 'ok', 'older-format' or false. */
export function checkEntry(r, prevHash) {
  if (r.prev_hash !== prevHash) return false;
  const base = {
    org: r.org_id, actor: r.actor_id, action: r.action, objectType: r.object_type, objectId: r.object_id,
    summary: r.summary, details: r.details, createdAt: new Date(r.created_at).toISOString(), prevHash,
  };
  if (sha256(stableStringify(base)) === r.hash) return 'ok';
  const older = olderUploadFormat(r);
  if (older && sha256(stableStringify({ ...base, details: older })) === r.hash) return 'older-format';
  return false;
}

export async function verifyChain() {
  const rows = await many('SELECT * FROM audit_events ORDER BY seq ASC');
  let prevHash = 'genesis';
  let olderFormat = 0;
  for (const r of rows) {
    const ok = checkEntry(r, prevHash);
    if (!ok) return { intact: false, checked: rows.length, brokenAt: Number(r.seq) };
    if (ok === 'older-format') olderFormat++;
    prevHash = r.hash;
  }
  return { intact: true, checked: rows.length, olderFormat };
}

export async function recentActivity(orgId, { objectType, objectId, limit = 50, before, withActor = false } = {}) {
  const params = [orgId];
  let where = 'a.org_id = $1';
  if (objectType) { params.push(objectType); where += ` AND a.object_type = $${params.length}`; }
  if (objectId) { params.push(String(objectId)); where += ` AND a.object_id = $${params.length}`; }
  if (before) { params.push(before); where += ` AND a.seq < $${params.length}`; }
  params.push(Math.min(Number(limit) || 50, 500));
  return many(
    `SELECT a.seq, a.action, a.object_type, a.object_id, a.summary, a.details, a.created_at, a.ip,${withActor ? ' a.actor_id,' : ''} u.name AS actor_name, u.email AS actor_email
     FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
     WHERE ${where} ORDER BY a.seq DESC LIMIT $${params.length}`, params,
  );
}

/**
 * The activity a person may see, by role.
 * - `audit.view` (organisation admin, safety lead, auditor, or a custom role with it): the whole
 *   organisation log, including addresses and details.
 * - Everyone else: their own actions, activity on investigations they can see, case-data activity
 *   when they can view data, and changes made to their own account. Other people's addresses and
 *   internal details are never included.
 * Search runs in the database, so it covers the whole log, not just the latest page.
 */
export const ACTIVITY_TYPES = ['investigation', 'user', 'role', 'team', 'dataset', 'document', 'organisation', 'report', 'agent_token', 'invitation', 'template'];
export async function activityFor(ctx, { type, q, before, limit = 100, max = 500 } = {}) {
  const full = has(ctx, 'audit.view');
  const params = [];
  let where;
  if (full) { params.push(ctx.orgId); where = 'a.org_id = $1'; } else {
    const vis = visibleInvestigationsSql(ctx, params, 'i'); // pushes the organisation as $1
    params.push(ctx.user.id);
    const me = params.length;
    const mine = [
      `a.actor_id = $${me}::uuid`,
      `(a.object_type = 'investigation' AND a.object_id IN (SELECT i.id::text FROM investigations i WHERE ${vis}))`,
      `(a.object_type = 'user' AND a.object_id = $${me}::text)`,
    ];
    if (has(ctx, 'data.view')) mine.push(`a.object_type = 'dataset'`);
    where = `a.org_id = $1 AND (${mine.join(' OR ')})`;
  }
  if (type && ACTIVITY_TYPES.includes(type)) { params.push(type); where += ` AND a.object_type = $${params.length}`; }
  const term = String(q || '').trim().slice(0, 100);
  if (term) {
    params.push(`%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const t = params.length;
    where += ` AND (a.summary ILIKE $${t} OR a.action ILIKE $${t} OR u.name ILIKE $${t} OR u.email ILIKE $${t})`;
  }
  if (before && /^\d+$/.test(String(before))) { params.push(String(before)); where += ` AND a.seq < $${params.length}::bigint`; }
  params.push(Math.max(1, Math.min(Number(limit) || 100, max)));
  const rows = await many(
    `SELECT a.seq, a.action, a.object_type, a.object_id, a.summary, a.details, a.created_at, a.ip, a.actor_id, u.name AS actor_name, u.email AS actor_email
     FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
     WHERE ${where} ORDER BY a.seq DESC LIMIT $${params.length}`, params,
  );
  return { scope: full ? 'organisation' : 'personal', items: rows.map((r) => redactEntry(ctx, r, full)) };
}

/** Entries for people without `audit.view`: no addresses or internal details, except their own. */
export function redactEntry(ctx, r, full = has(ctx, 'audit.view')) {
  const { actor_id: actorId, ...rest } = r;
  if (full || actorId === ctx.user.id) return { ...rest, seq: Number(r.seq), mine: actorId === ctx.user.id };
  const { ip, details, ...safe } = rest;
  return { ...safe, seq: Number(r.seq), mine: false };
}

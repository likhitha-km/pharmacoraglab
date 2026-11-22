import { q, many } from '../db/index.js';

/** In-app notifications. Never notifies the person who caused the event. */
/** Kinds of notification a person can switch off (all on by default). */
export const NOTIFICATION_KINDS = ['assignment', 'review', 'comment', 'mention', 'watch', 'reminder'];

export async function notify(orgId, userIds, { kind, title, body = '', link = '' }, exceptUserId = null) {
  let targets = [...new Set(userIds.filter(Boolean))].filter((u) => u !== exceptUserId);
  if (!targets.length) return;
  // Respect each person's notification preferences.
  if (NOTIFICATION_KINDS.includes(kind)) {
    const prefs = await many('SELECT id, preferences FROM users WHERE id = ANY($1::uuid[])', [targets]);
    const off = new Set(prefs.filter((p) => p.preferences?.notifications?.[kind] === false).map((p) => p.id));
    targets = targets.filter((u) => !off.has(u));
  }
  for (const uid of targets) {
    await q('INSERT INTO notifications (org_id, user_id, kind, title, body, link) VALUES ($1,$2,$3,$4,$5,$6)',
      [orgId, uid, kind, title, body, link]);
  }
}

export async function investigationPeople(investigationId, roles = null) {
  const rows = await many('SELECT user_id, role FROM investigation_members WHERE investigation_id=$1', [investigationId]);
  return rows.filter((r) => !roles || roles.includes(r.role)).map((r) => r.user_id);
}

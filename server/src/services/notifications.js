import { q, many } from '../db/index.js';

/** In-app notifications. Never notifies the person who caused the event. */
export async function notify(orgId, userIds, { kind, title, body = '', link = '' }, exceptUserId = null) {
  const targets = [...new Set(userIds.filter(Boolean))].filter((u) => u !== exceptUserId);
  for (const uid of targets) {
    await q('INSERT INTO notifications (org_id, user_id, kind, title, body, link) VALUES ($1,$2,$3,$4,$5,$6)',
      [orgId, uid, kind, title, body, link]);
  }
}

export async function investigationPeople(investigationId, roles = null) {
  const rows = await many('SELECT user_id, role FROM investigation_members WHERE investigation_id=$1', [investigationId]);
  return rows.filter((r) => !roles || roles.includes(r.role)).map((r) => r.user_id);
}

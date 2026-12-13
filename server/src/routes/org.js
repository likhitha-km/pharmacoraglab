import { Router } from 'express';
import { z } from 'zod';
import { q, one, many } from '../db/index.js';
import { config } from '../config.js';
import { parse, badRequest, notFound, conflict, forbidden, sha256, randomToken, fileSha256 } from '../lib/util.js';
import { usageFor, usageWorkbook, usageCsv } from '../reports/usage.js';
import { requireOrg, requirePerm } from '../auth/session.js';
import { audit, activityFor, verifyChain } from '../services/audit.js';
import { ALL_PERMISSIONS, PERMISSIONS, has } from '../permissions/index.js';

const r = Router();
r.use(requireOrg);

const DEFAULT_SETTINGS = { retentionDays: 0, exportPolicy: 'permitted', auditorsCanExport: false, requireTwoStep: false, watchDefaultDays: 7 };

r.get('/', async (req, res) => {
  const o = await one('SELECT id, name, slug, industry, size, region, settings, created_at FROM organisations WHERE id=$1', [req.ctx.orgId]);
  res.json({ ...o, settings: { ...DEFAULT_SETTINGS, ...(o.settings || {}) } });
});

r.patch('/', requirePerm('org.settings'), async (req, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(2).max(120).optional(), industry: z.string().max(80).nullable().optional(), size: z.string().max(40).nullable().optional(), region: z.string().max(80).nullable().optional(),
    settings: z.object({ retentionDays: z.number().int().min(0).max(3650).optional(), exportPolicy: z.enum(['permitted', 'approved_only', 'disabled']).optional(),
      auditorsCanExport: z.boolean().optional(), requireTwoStep: z.boolean().optional(), watchDefaultDays: z.number().int().min(1).max(90).optional() }).optional(),
  }), req.body);
  const before = await one('SELECT name, industry, size, region, settings FROM organisations WHERE id=$1', [req.ctx.orgId]);
  await q(`UPDATE organisations SET name=COALESCE($2,name), industry=COALESCE($3,industry), size=COALESCE($4,size), region=COALESCE($5,region),
           settings = settings || $6::jsonb WHERE id=$1`, [req.ctx.orgId, b.name || null, b.industry ?? null, b.size ?? null, b.region ?? null, JSON.stringify(b.settings || {})]);
  await audit(req.ctx, 'organisation.settings_changed', { objectType: 'organisation', objectId: req.ctx.orgId, summary: 'Organisation settings changed', details: { before, changes: b } });
  res.json({ ok: true });
});

// People directory (any member — used for assigning work)
r.get('/people', async (req, res) => {
  res.json(await many(`SELECT u.id, u.name, u.email, r.name AS role, r.key AS role_key FROM memberships m JOIN users u ON u.id=m.user_id JOIN roles r ON r.id=m.role_id
    WHERE m.org_id=$1 AND m.status='active' ORDER BY u.name`, [req.ctx.orgId]));
});

r.get('/members', requirePerm('members.manage'), async (req, res) => {
  res.json(await many(`SELECT u.id, u.name, u.email, u.mfa_enabled, u.last_login_at, m.status, m.created_at AS joined_at, r.id AS role_id, r.name AS role, r.key AS role_key,
      COALESCE((SELECT json_agg(t.name) FROM team_members tm JOIN teams t ON t.id=tm.team_id WHERE tm.user_id=u.id AND tm.org_id=m.org_id), '[]'::json) AS teams
    FROM memberships m JOIN users u ON u.id=m.user_id JOIN roles r ON r.id=m.role_id WHERE m.org_id=$1 ORDER BY m.status, u.name`, [req.ctx.orgId]));
});

async function roleInOrg(orgId, roleId) {
  return one('SELECT * FROM roles WHERE id=$1 AND (org_id IS NULL OR org_id=$2)', [roleId, orgId]);
}

async function adminCount(orgId) {
  return (await one(`SELECT count(*)::int AS n FROM memberships m JOIN roles r ON r.id=m.role_id WHERE m.org_id=$1 AND m.status='active' AND r.permissions ? 'members.manage'`, [orgId])).n;
}

r.patch('/members/:userId', requirePerm('members.manage'), async (req, res) => {
  const b = parse(z.object({ roleId: z.string().uuid().optional(), status: z.enum(['active', 'deactivated']).optional() }), req.body);
  const m = await one(`SELECT m.*, r.name AS role_name, r.permissions, u.email FROM memberships m JOIN roles r ON r.id=m.role_id JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.user_id=$2`, [req.ctx.orgId, req.params.userId]);
  if (!m) throw notFound('Member not found.');
  const losingAdmin = (b.status === 'deactivated' || b.roleId) && (m.permissions || []).includes('members.manage');
  if (b.roleId) {
    const role = await roleInOrg(req.ctx.orgId, b.roleId);
    if (!role) throw badRequest('Unknown role.');
    if (losingAdmin && !(role.permissions || []).includes('members.manage') && (await adminCount(req.ctx.orgId)) <= 1) throw conflict('An organisation must keep at least one administrator.');
    await q('UPDATE memberships SET role_id=$3 WHERE org_id=$1 AND user_id=$2', [req.ctx.orgId, req.params.userId, b.roleId]);
    await audit(req.ctx, 'member.role_changed', { objectType: 'user', objectId: req.params.userId, summary: `${m.email}: ${m.role_name} → ${role.name}`, details: { from: m.role_name, to: role.name } });
  }
  if (b.status) {
    if (req.params.userId === req.ctx.user.id && b.status === 'deactivated') throw badRequest('You cannot deactivate yourself.');
    if (b.status === 'deactivated' && losingAdmin && (await adminCount(req.ctx.orgId)) <= 1) throw conflict('An organisation must keep at least one administrator.');
    await q('UPDATE memberships SET status=$3 WHERE org_id=$1 AND user_id=$2', [req.ctx.orgId, req.params.userId, b.status]);
    if (b.status === 'deactivated') await q('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND org_id=$2 AND revoked_at IS NULL', [req.params.userId, req.ctx.orgId]);
    await audit(req.ctx, b.status === 'active' ? 'member.reactivated' : 'member.deactivated', { objectType: 'user', objectId: req.params.userId, summary: `${m.email} ${b.status === 'active' ? 'reactivated' : 'deactivated'}` });
  }
  res.json({ ok: true });
});

r.post('/members/:userId/reset-link', requirePerm('members.manage'), async (req, res) => {
  const m = await one(`SELECT u.email, m.role_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.user_id=$2`, [req.ctx.orgId, req.params.userId]);
  if (!m) throw notFound();
  const token = randomToken();
  await q(`INSERT INTO invitations (org_id, email, role_id, token_hash, purpose, invited_by, expires_at) VALUES ($1,$2,$3,$4,'reset',$5, now() + interval '24 hours')`,
    [req.ctx.orgId, m.email, m.role_id, sha256(token), req.ctx.user.id]);
  await audit(req.ctx, 'member.reset_link_created', { objectType: 'user', objectId: req.params.userId, summary: `Password reset link created for ${m.email}` });
  res.json({ link: `${config.appUrl}/invite/${token}`, expiresInHours: 24 });
});

r.get('/invitations', requirePerm('members.manage'), async (req, res) => {
  res.json(await many(`SELECT i.id, i.email, i.purpose, i.expires_at, i.accepted_at, i.revoked_at, i.created_at, r.name AS role, t.name AS team, u.name AS invited_by
    FROM invitations i JOIN roles r ON r.id=i.role_id LEFT JOIN teams t ON t.id=i.team_id LEFT JOIN users u ON u.id=i.invited_by
    WHERE i.org_id=$1 AND i.purpose='invite' ORDER BY i.created_at DESC LIMIT 200`, [req.ctx.orgId]));
});

r.post('/invitations', requirePerm('members.manage'), async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().email(), roleId: z.string().uuid(), teamId: z.string().uuid().nullable().optional() }), req.body);
  const role = await roleInOrg(req.ctx.orgId, b.roleId);
  if (!role) throw badRequest('Unknown role.');
  if (b.teamId && !(await one('SELECT 1 FROM teams WHERE id=$1 AND org_id=$2', [b.teamId, req.ctx.orgId]))) throw badRequest('Unknown team.');
  const existing = await one(`SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND u.email=$2 AND m.status='active'`, [req.ctx.orgId, b.email]);
  if (existing) throw conflict('This person is already a member.');
  await q(`UPDATE invitations SET revoked_at=now() WHERE org_id=$1 AND email=$2 AND accepted_at IS NULL AND revoked_at IS NULL AND purpose='invite'`, [req.ctx.orgId, b.email]);
  const token = randomToken();
  await q(`INSERT INTO invitations (org_id, email, role_id, team_id, token_hash, invited_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6, now() + interval '7 days')`,
    [req.ctx.orgId, b.email, b.roleId, b.teamId || null, sha256(token), req.ctx.user.id]);
  await audit(req.ctx, 'member.invited', { objectType: 'invitation', objectId: b.email, summary: `${b.email} invited as ${role.name}` });
  res.status(201).json({ link: `${config.appUrl}/invite/${token}`, expiresInDays: 7 });
});

r.delete('/invitations/:id', requirePerm('members.manage'), async (req, res) => {
  const inv = await one('UPDATE invitations SET revoked_at=now() WHERE id=$1 AND org_id=$2 AND accepted_at IS NULL RETURNING email', [req.params.id, req.ctx.orgId]);
  if (!inv) throw notFound();
  await audit(req.ctx, 'member.invitation_revoked', { objectType: 'invitation', objectId: inv.email, summary: `Invitation for ${inv.email} withdrawn` });
  res.json({ ok: true });
});

// ─── Roles ──────────────────────────────────────────────────────────────────
r.get('/roles', async (req, res) => {
  const roles = await many(`SELECT r.*, (SELECT count(*)::int FROM memberships m WHERE m.role_id=r.id AND m.org_id=$1 AND m.status='active') AS members
    FROM roles r WHERE r.org_id IS NULL OR r.org_id=$1 ORDER BY r.is_system DESC, r.level, r.name`, [req.ctx.orgId]);
  res.json({ roles, permissions: PERMISSIONS });
});

const RoleBody = z.object({
  name: z.string().trim().min(2).max(60), description: z.string().max(300).optional().default(''),
  permissions: z.array(z.string()).refine((ps) => ps.every((p) => ALL_PERMISSIONS.includes(p)), 'unknown permission'),
  scope: z.enum(['organisation', 'team', 'assigned']).default('assigned'),
});

r.post('/roles', requirePerm('roles.manage'), async (req, res) => {
  const b = parse(RoleBody, req.body);
  // Least privilege: you cannot grant what you do not have.
  const extra = b.permissions.filter((p) => !has(req.ctx, p) && p !== 'report.approve');
  if (extra.length) throw forbidden('You cannot create a role with permissions you do not hold yourself.');
  const key = `custom_${b.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30)}_${randomToken(3).toLowerCase()}`;
  const role = await one(`INSERT INTO roles (org_id, key, name, description, permissions, scope, level, is_system) VALUES ($1,$2,$3,$4,$5,$6,7,false) RETURNING *`,
    [req.ctx.orgId, key, b.name, b.description, JSON.stringify(b.permissions), b.scope]);
  await audit(req.ctx, 'role.created', { objectType: 'role', objectId: role.id, summary: `Custom role "${b.name}" created`, details: { permissions: b.permissions, scope: b.scope } });
  res.status(201).json(role);
});

r.patch('/roles/:id', requirePerm('roles.manage'), async (req, res) => {
  const role = await one('SELECT * FROM roles WHERE id=$1 AND org_id=$2', [req.params.id, req.ctx.orgId]);
  if (!role) throw notFound('Only custom roles can be edited.');
  const b = parse(RoleBody, req.body);
  await q('UPDATE roles SET name=$2, description=$3, permissions=$4, scope=$5 WHERE id=$1', [role.id, b.name, b.description, JSON.stringify(b.permissions), b.scope]);
  await audit(req.ctx, 'role.changed', { objectType: 'role', objectId: role.id, summary: `Role "${b.name}" changed`, details: { before: role.permissions, after: b.permissions } });
  res.json({ ok: true });
});

r.delete('/roles/:id', requirePerm('roles.manage'), async (req, res) => {
  const role = await one('SELECT * FROM roles WHERE id=$1 AND org_id=$2', [req.params.id, req.ctx.orgId]);
  if (!role) throw notFound('Only custom roles can be deleted.');
  const used = await one('SELECT count(*)::int AS n FROM memberships WHERE role_id=$1', [role.id]);
  if (used.n) throw conflict('Move members to another role before deleting this one.');
  await q('DELETE FROM roles WHERE id=$1', [role.id]);
  await audit(req.ctx, 'role.deleted', { objectType: 'role', objectId: role.id, summary: `Role "${role.name}" deleted` });
  res.json({ ok: true });
});

// ─── Teams ──────────────────────────────────────────────────────────────────
r.get('/teams', async (req, res) => {
  res.json(await many(`SELECT t.*, COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'email', u.email)) FROM team_members tm JOIN users u ON u.id=tm.user_id WHERE tm.team_id=t.id), '[]'::json) AS members
    FROM teams t WHERE t.org_id=$1 ORDER BY t.name`, [req.ctx.orgId]));
});

r.post('/teams', requirePerm('teams.manage'), async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), description: z.string().max(300).optional() }), req.body);
  const t = await one('INSERT INTO teams (org_id, name, description) VALUES ($1,$2,$3) RETURNING *', [req.ctx.orgId, b.name, b.description || null]);
  await audit(req.ctx, 'team.created', { objectType: 'team', objectId: t.id, summary: `Team "${b.name}" created` });
  res.status(201).json(t);
});

r.patch('/teams/:id', requirePerm('teams.manage'), async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), description: z.string().max(300).optional() }), req.body);
  const t = await one('UPDATE teams SET name=COALESCE($3,name), description=COALESCE($4,description) WHERE id=$1 AND org_id=$2 RETURNING *', [req.params.id, req.ctx.orgId, b.name || null, b.description ?? null]);
  if (!t) throw notFound();
  res.json(t);
});

r.delete('/teams/:id', requirePerm('teams.manage'), async (req, res) => {
  const t = await one('DELETE FROM teams WHERE id=$1 AND org_id=$2 RETURNING name', [req.params.id, req.ctx.orgId]);
  if (!t) throw notFound();
  await audit(req.ctx, 'team.deleted', { objectType: 'team', objectId: req.params.id, summary: `Team "${t.name}" deleted` });
  res.json({ ok: true });
});

r.post('/teams/:id/members', requirePerm('teams.manage'), async (req, res) => {
  const b = parse(z.object({ userId: z.string().uuid() }), req.body);
  const t = await one('SELECT * FROM teams WHERE id=$1 AND org_id=$2', [req.params.id, req.ctx.orgId]);
  const m = await one(`SELECT u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.user_id=$2 AND m.status='active'`, [req.ctx.orgId, b.userId]);
  if (!t || !m) throw notFound();
  await q('INSERT INTO team_members (team_id, user_id, org_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [t.id, b.userId, req.ctx.orgId]);
  await audit(req.ctx, 'team.member_added', { objectType: 'team', objectId: t.id, summary: `${m.email} added to team "${t.name}"` });
  res.json({ ok: true });
});

r.delete('/teams/:id/members/:userId', requirePerm('teams.manage'), async (req, res) => {
  await q('DELETE FROM team_members WHERE team_id=$1 AND user_id=$2 AND org_id=$3', [req.params.id, req.params.userId, req.ctx.orgId]);
  await audit(req.ctx, 'team.member_removed', { objectType: 'team', objectId: req.params.id, summary: 'Member removed from team' });
  res.json({ ok: true });
});

// ─── Activity log & usage ───────────────────────────────────────────────────
/**
 * Activity log, by role: `audit.view` sees the whole organisation; everyone else sees their own
 * activity and activity on what they can open (see activityFor).
 */
r.get('/audit', async (req, res) => {
  const out = await activityFor(req.ctx, { type: req.query.type, q: req.query.q, before: req.query.before, limit: req.query.limit || 100 });
  res.setHeader('X-Activity-Scope', out.scope);
  res.json(out.items);
});

r.get('/audit/verify', requirePerm('audit.view'), async (req, res) => {
  const result = await verifyChain();
  // The chain spans the platform; report only this organisation's own entry count.
  const own = await one('SELECT count(*)::int AS n FROM audit_events WHERE org_id=$1', [req.ctx.orgId]);
  await audit(req.ctx, 'audit.integrity_checked', { objectType: 'organisation', objectId: req.ctx.orgId, summary: result.intact ? 'Activity log integrity confirmed' : 'Activity log integrity problem detected' });
  res.json({ ...result, checked: own.n });
});

r.get('/audit/export', async (req, res) => {
  const full = has(req.ctx, 'audit.view');
  if (!full) {
    if (!has(req.ctx, 'report.export')) throw forbidden('Your role does not allow downloads.');
    if ((req.ctx.membership?.org_settings?.exportPolicy || 'permitted') === 'disabled') throw forbidden('Downloads are turned off for this organisation.');
  }
  const { scope, items } = await activityFor(req.ctx, { type: req.query.type, q: req.query.q, limit: 10000, max: 10000 });
  const esc = (v) => { const t = String(v ?? ''); const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; return `"${safe.replace(/"/g, '""')}"`; };
  const head = ['When', 'Who', 'Email', 'Action', 'Summary', 'Item type', 'Item', ...(full ? ['Address'] : [])];
  const csv = [head.map(esc).join(',')].concat(items.map((x) => [new Date(x.created_at).toISOString(), x.actor_name || 'Automatic', x.actor_email || '', x.action, x.summary,
    x.object_type || '', x.object_id || '', ...(full ? [x.ip || ''] : [])].map(esc).join(','))).join('\r\n');
  const filters = [req.query.type && `type ${req.query.type}`, req.query.q && `search "${String(req.query.q).slice(0, 60)}"`].filter(Boolean).join(', ');
  await audit(req.ctx, 'audit.exported', { objectType: 'organisation', objectId: req.ctx.orgId,
    summary: `${scope === 'organisation' ? 'Activity log' : 'Own activity'} exported (${items.length} entries${filters ? `; ${filters}` : ''})`, details: { scope, type: req.query.type || null, q: req.query.q || null, entries: items.length } });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${scope === 'organisation' ? 'activity-log' : 'my-activity'}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`\uFEFF${csv}`);
});

/** Usage, by role: everyone sees their own; `usage.view` sees the organisation in detail. */
r.get('/usage', async (req, res) => {
  res.json(await usageFor(req.ctx, { months: req.query.months }));
});

r.get('/usage/export', async (req, res) => {
  const full = has(req.ctx, 'usage.view');
  if (!full) {
    if (!has(req.ctx, 'report.export')) throw forbidden('Your role does not allow downloads.');
    if ((req.ctx.membership?.org_settings?.exportPolicy || 'permitted') === 'disabled') throw forbidden('Downloads are turned off for this organisation.');
  }
  const u = await usageFor(req.ctx, { months: req.query.months });
  const xlsx = req.query.format !== 'csv';
  const buffer = xlsx ? await usageWorkbook(req.ctx, u) : usageCsv(u);
  const fileName = `${u.scope === 'organisation' ? 'usage' : 'my-usage'}_${u.since}_${u.generatedAt.slice(0, 10)}.${xlsx ? 'xlsx' : 'csv'}`;
  const hash = fileSha256(buffer);
  await audit(req.ctx, 'usage.exported', { objectType: 'organisation', objectId: req.ctx.orgId,
    summary: `${u.scope === 'organisation' ? 'Organisation usage' : 'Own usage'} downloaded as ${xlsx ? 'Excel' : 'CSV'} (${u.months} months)`, details: { scope: u.scope, months: u.months, fileName, sha256: hash } });
  res.setHeader('Content-Type', xlsx ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('X-Content-SHA256', hash);
  res.send(buffer);
});

export default r;

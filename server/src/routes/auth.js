import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import QRCode from 'qrcode';
import { generateSecret, generateURI, verify as verifyTotp } from 'otplib';
import { q, one, many, tx } from '../db/index.js';
import { config } from '../config.js';
import { parse, badRequest, unauthorized, forbidden, notFound, conflict, encrypt, decrypt, slugify, sha256, randomToken } from '../lib/util.js';
import { hashPassword, checkPassword, passwordProblem, createSession, clearSession, requireAuth, attachOrg } from '../auth/session.js';
import { audit } from '../services/audit.js';
import { PERMISSIONS } from '../permissions/index.js';
import { DEMO_PASSWORD, demoAccounts, isDemoAccount } from '../auth/demo.js';

const r = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please wait a few minutes and try again.' } });

const email = z.string().trim().toLowerCase().email();

async function orgsFor(userId) {
  return many(`SELECT o.id, o.name, o.slug, r.name AS role_name, r.key AS role_key FROM memberships m JOIN organisations o ON o.id=m.org_id JOIN roles r ON r.id=m.role_id
    WHERE m.user_id=$1 AND m.status='active' AND o.status='active' ORDER BY o.name`, [userId]);
}

export async function mePayload(ctx) {
  if (!ctx.user) return { user: null };
  const orgs = await orgsFor(ctx.user.id);
  return {
    user: { id: ctx.user.id, email: ctx.user.email, name: ctx.user.name, mfaEnabled: ctx.user.mfa_enabled, isPlatformAdmin: ctx.user.is_platform_admin, preferences: ctx.user.preferences || {} },
    organisations: orgs,
    activeOrg: ctx.orgId ? { id: ctx.orgId, name: ctx.membership.org_name, role: ctx.membership.role_name, roleKey: ctx.membership.role_key, settings: ctx.membership.org_settings || {} } : null,
    permissions: [...(ctx.permissions || [])],
    permissionLabels: PERMISSIONS,
  };
}

r.get('/me', async (req, res) => res.json(await mePayload(req.ctx)));

r.get('/config', async (_req, res) => {
  const accounts = await demoAccounts();
  res.json({ allowSignup: config.allowSignup, demo: accounts.length ? { password: DEMO_PASSWORD, accounts } : null });
});

r.post('/signup', loginLimiter, async (req, res) => {
  if (!config.allowSignup) throw badRequest('New organisations are created by invitation only.');
  const b = parse(z.object({ name: z.string().trim().min(2).max(120), email, password: z.string(), organisation: z.string().trim().min(2).max(120),
    industry: z.string().max(80).optional(), size: z.string().max(40).optional(), region: z.string().max(80).optional() }), req.body);
  const p = passwordProblem(b.password); if (p) throw badRequest(p);
  if (await one('SELECT 1 FROM users WHERE email=$1', [b.email])) throw conflict('An account with this email already exists. Sign in instead.');
  const hash = await hashPassword(b.password);
  const adminRole = await one(`SELECT id FROM roles WHERE org_id IS NULL AND key='org_admin'`);
  const { user, org } = await tx(async (t) => {
    let slug = slugify(b.organisation);
    const taken = (await t.query('SELECT 1 FROM organisations WHERE slug=$1', [slug])).rows[0];
    if (taken) slug = `${slug}-${randomToken(3).toLowerCase()}`;
    const o = (await t.query('INSERT INTO organisations (name, slug, industry, size, region) VALUES ($1,$2,$3,$4,$5) RETURNING *', [b.organisation, slug, b.industry || null, b.size || null, b.region || null])).rows[0];
    const isPlatform = config.platformAdminEmails.includes(b.email);
    const u = (await t.query('INSERT INTO users (email, name, password_hash, is_platform_admin) VALUES ($1,$2,$3,$4) RETURNING *', [b.email, b.name, hash, isPlatform])).rows[0];
    await t.query('INSERT INTO memberships (org_id, user_id, role_id) VALUES ($1,$2,$3)', [o.id, u.id, adminRole.id]);
    return { user: u, org: o };
  });
  await createSession(res, user, org.id, req);
  req.ctx.user = user;
  await attachOrg(req.ctx, org.id);
  await audit(req.ctx, 'organisation.created', { orgId: org.id, objectType: 'organisation', objectId: org.id, summary: `Organisation "${org.name}" created by ${user.email}` });
  res.status(201).json(await mePayload(req.ctx));
});

r.post('/login', loginLimiter, async (req, res) => {
  const b = parse(z.object({ email, password: z.string().min(1), code: z.string().trim().optional() }), req.body);
  const user = await one('SELECT * FROM users WHERE email=$1', [b.email]);
  const fail = async () => {
    if (user && !isDemoAccount(user.email)) await q(`UPDATE users SET failed_logins=failed_logins+1, locked_until = CASE WHEN failed_logins+1 >= 8 THEN now() + interval '15 minutes' ELSE locked_until END WHERE id=$1`, [user.id]);
    throw unauthorized('Email or password is incorrect.');
  };
  if (!user || user.status !== 'active') return fail();
  if (user.locked_until && new Date(user.locked_until) > new Date()) throw unauthorized('This account is temporarily locked after several failed attempts. Try again in 15 minutes.');
  if (!(await checkPassword(b.password, user.password_hash))) return fail();
  if (user.mfa_enabled) {
    if (!b.code) return res.status(401).json({ error: 'Enter the 6-digit code from your authenticator app.', code: 'mfa_required' });
    const ok = (await verifyTotp({ secret: decrypt(user.mfa_secret_enc), token: b.code })).valid;
    if (!ok) return fail();
  }
  await q('UPDATE users SET failed_logins=0, locked_until=NULL, last_login_at=now() WHERE id=$1', [user.id]);
  const orgs = await orgsFor(user.id);
  const last = user.preferences?.lastOrgId;
  const orgId = orgs.find((o) => o.id === last)?.id || orgs[0]?.id || null;
  await createSession(res, user, orgId, req);
  req.ctx.user = user;
  if (orgId) await attachOrg(req.ctx, orgId);
  await audit(req.ctx, 'user.signed_in', { orgId, objectType: 'user', objectId: user.id, summary: `${user.email} signed in` });
  res.json(await mePayload(req.ctx));
});

r.post('/logout', async (req, res) => {
  if (req.ctx.sessionId) {
    await q('UPDATE sessions SET revoked_at=now() WHERE id=$1', [req.ctx.sessionId]);
    await audit(req.ctx, 'user.signed_out', { objectType: 'user', objectId: req.ctx.user?.id, summary: `${req.ctx.user?.email} signed out` });
  }
  clearSession(res);
  res.json({ ok: true });
});

r.post('/switch-org', requireAuth, async (req, res) => {
  const b = parse(z.object({ orgId: z.string().uuid() }), req.body);
  await attachOrg(req.ctx, b.orgId);
  if (!req.ctx.orgId) throw notFound('You are not a member of that organisation.');
  await q('UPDATE sessions SET org_id=$2 WHERE id=$1', [req.ctx.sessionId, b.orgId]);
  await q(`UPDATE users SET preferences = preferences || $2::jsonb WHERE id=$1`, [req.ctx.user.id, JSON.stringify({ lastOrgId: b.orgId })]);
  await audit(req.ctx, 'user.switched_organisation', { objectType: 'organisation', objectId: b.orgId, summary: `Switched to ${req.ctx.membership.org_name}` });
  res.json(await mePayload(req.ctx));
});

r.patch('/profile', requireAuth, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), preferences: z.record(z.string(), z.any()).optional() }), req.body);
  if (b.name) await q('UPDATE users SET name=$2 WHERE id=$1', [req.ctx.user.id, b.name]);
  if (b.preferences) await q('UPDATE users SET preferences = preferences || $2::jsonb WHERE id=$1', [req.ctx.user.id, JSON.stringify(b.preferences)]);
  res.json({ ok: true });
});

const demoGuard = (req) => { if (isDemoAccount(req.ctx.user?.email)) throw forbidden('This is a shared demo account, so its password and two-step sign-in cannot be changed. Create your own workspace from the sign-up page to try this.'); };

r.post('/password', requireAuth, async (req, res) => {
  demoGuard(req);
  const b = parse(z.object({ current: z.string(), next: z.string() }), req.body);
  const u = await one('SELECT password_hash FROM users WHERE id=$1', [req.ctx.user.id]);
  if (!(await checkPassword(b.current, u.password_hash))) throw badRequest('Current password is incorrect.');
  const p = passwordProblem(b.next); if (p) throw badRequest(p);
  await q('UPDATE users SET password_hash=$2 WHERE id=$1', [req.ctx.user.id, await hashPassword(b.next)]);
  await q('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL', [req.ctx.user.id, req.ctx.sessionId]);
  await audit(req.ctx, 'user.password_changed', { objectType: 'user', objectId: req.ctx.user.id, summary: 'Password changed; other sessions signed out' });
  res.json({ ok: true });
});

// ─── Two-step sign-in ───────────────────────────────────────────────────────
r.post('/mfa/setup', requireAuth, async (req, res) => {
  demoGuard(req);
  const secret = generateSecret();
  await q('UPDATE users SET mfa_secret_enc=$2 WHERE id=$1 AND mfa_enabled=false', [req.ctx.user.id, encrypt(secret)]);
  const uri = generateURI({ issuer: 'PharmacoRAG', label: req.ctx.user.email, secret });
  res.json({ qr: await QRCode.toDataURL(uri), secret });
});

r.post('/mfa/enable', requireAuth, async (req, res) => {
  demoGuard(req);
  const b = parse(z.object({ code: z.string().trim().min(6).max(8) }), req.body);
  const u = await one('SELECT mfa_secret_enc FROM users WHERE id=$1', [req.ctx.user.id]);
  if (!u?.mfa_secret_enc) throw badRequest('Start the set-up again.');
  if (!(await verifyTotp({ secret: decrypt(u.mfa_secret_enc), token: b.code })).valid) throw badRequest('That code did not match. Check the time on your phone and try again.');
  await q('UPDATE users SET mfa_enabled=true WHERE id=$1', [req.ctx.user.id]);
  await audit(req.ctx, 'user.two_step_enabled', { objectType: 'user', objectId: req.ctx.user.id, summary: 'Two-step sign-in turned on' });
  res.json({ ok: true });
});

r.post('/mfa/disable', requireAuth, async (req, res) => {
  const b = parse(z.object({ password: z.string() }), req.body);
  const u = await one('SELECT password_hash FROM users WHERE id=$1', [req.ctx.user.id]);
  if (!(await checkPassword(b.password, u.password_hash))) throw badRequest('Password is incorrect.');
  await q('UPDATE users SET mfa_enabled=false, mfa_secret_enc=NULL WHERE id=$1', [req.ctx.user.id]);
  await audit(req.ctx, 'user.two_step_disabled', { objectType: 'user', objectId: req.ctx.user.id, summary: 'Two-step sign-in turned off' });
  res.json({ ok: true });
});

r.get('/sessions', requireAuth, async (req, res) => {
  const rows = await many(`SELECT id, created_at, last_seen_at, user_agent, ip FROM sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_seen_at DESC`, [req.ctx.user.id]);
  res.json(rows.map((s) => ({ ...s, current: s.id === req.ctx.sessionId })));
});

r.delete('/sessions', requireAuth, async (req, res) => {
  const rows = await many('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL RETURNING id', [req.ctx.user.id, req.ctx.sessionId]);
  res.json({ ok: true, signedOut: rows.length });
});

r.delete('/sessions/:id', requireAuth, async (req, res) => {
  await q('UPDATE sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2', [req.params.id, req.ctx.user.id]);
  res.json({ ok: true });
});

// ─── Invitations & password reset links ─────────────────────────────────────
async function findInvite(token) {
  return one(`SELECT i.*, o.name AS org_name, r.name AS role_name FROM invitations i JOIN organisations o ON o.id=i.org_id JOIN roles r ON r.id=i.role_id
    WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()`, [sha256(token)]);
}

r.get('/invitations/:token', async (req, res) => {
  const inv = await findInvite(req.params.token);
  if (!inv) throw notFound('This link has expired or has already been used. Ask your administrator for a new one.');
  const existing = await one('SELECT id FROM users WHERE email=$1', [inv.email]);
  res.json({ email: inv.email, organisation: inv.org_name, role: inv.role_name, purpose: inv.purpose, hasAccount: !!existing });
});

r.post('/invitations/:token/accept', loginLimiter, async (req, res) => {
  const inv = await findInvite(req.params.token);
  if (!inv) throw notFound('This link has expired or has already been used.');
  const b = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), password: z.string() }), req.body);
  let user = await one('SELECT * FROM users WHERE email=$1', [inv.email]);
  if (inv.purpose === 'reset') {
    if (!user) throw notFound();
    const p = passwordProblem(b.password); if (p) throw badRequest(p);
    await q('UPDATE users SET password_hash=$2, failed_logins=0, locked_until=NULL WHERE id=$1', [user.id, await hashPassword(b.password)]);
    await q('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [user.id]);
  } else if (user) {
    if (!(await checkPassword(b.password, user.password_hash))) throw unauthorized('Password is incorrect for this existing account.');
  } else {
    const p = passwordProblem(b.password); if (p) throw badRequest(p);
    if (!b.name) throw badRequest('Please enter your name.');
    user = await one('INSERT INTO users (email, name, password_hash, is_platform_admin) VALUES ($1,$2,$3,$4) RETURNING *',
      [inv.email, b.name, await hashPassword(b.password), config.platformAdminEmails.includes(inv.email)]);
  }
  if (inv.purpose !== 'reset') {
    await q(`INSERT INTO memberships (org_id, user_id, role_id) VALUES ($1,$2,$3) ON CONFLICT (org_id, user_id) DO UPDATE SET role_id=$3, status='active'`, [inv.org_id, user.id, inv.role_id]);
    if (inv.team_id) await q('INSERT INTO team_members (team_id, user_id, org_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [inv.team_id, user.id, inv.org_id]);
  }
  await q('UPDATE invitations SET accepted_at=now() WHERE id=$1', [inv.id]);
  await createSession(res, user, inv.org_id, req);
  req.ctx.user = user;
  await attachOrg(req.ctx, inv.org_id);
  await audit(req.ctx, inv.purpose === 'reset' ? 'user.password_reset' : 'member.joined', { orgId: inv.org_id, objectType: 'user', objectId: user.id, summary: inv.purpose === 'reset' ? `${user.email} reset their password` : `${user.email} joined as ${inv.role_name}` });
  res.json(await mePayload(req.ctx));
});

export default r;

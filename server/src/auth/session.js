import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { q, one, many } from '../db/index.js';
import { config } from '../config.js';
import { unauthorized, forbidden, AppError } from '../lib/util.js';
import { has } from '../permissions/index.js';

export const COOKIE = 'prag_session';

export const hashPassword = (pw) => bcrypt.hash(pw, 12);
export const checkPassword = (pw, hash) => (hash ? bcrypt.compare(pw, hash) : false);

export function passwordProblem(pw) {
  if (!pw || pw.length < 10) return 'Use at least 10 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use a mix of letters and numbers.';
  return null;
}

export async function createSession(res, user, orgId, req) {
  const expires = new Date(Date.now() + config.sessionHours * 3600e3);
  const s = await one(`INSERT INTO sessions (user_id, org_id, expires_at, user_agent, ip) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [user.id, orgId, expires, String(req.headers['user-agent'] || '').slice(0, 300), req.ip]);
  const token = jwt.sign({ sid: s.id }, config.sessionSecret, { expiresIn: `${config.sessionHours}h` });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.isProduction, maxAge: config.sessionHours * 3600e3, path: '/' });
  return s.id;
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

/** Loads the signed-in user, active organisation, role permissions and teams. */
export async function loadContext(req, _res, next) {
  req.ctx = { ip: req.ip };
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  let payload;
  try { payload = jwt.verify(token, config.sessionSecret); } catch { return next(); }
  const s = await one(`SELECT * FROM sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at > now()`, [payload.sid]);
  if (!s) return next();
  const user = await one(`SELECT id, email, name, is_platform_admin, mfa_enabled, status, preferences FROM users WHERE id=$1`, [s.user_id]);
  if (!user || user.status !== 'active') return next();
  req.ctx.user = user;
  req.ctx.sessionId = s.id;
  if (Date.now() - new Date(s.last_seen_at).getTime() > 60e3) q('UPDATE sessions SET last_seen_at=now() WHERE id=$1', [s.id]).catch(() => {});
  if (s.org_id) await attachOrg(req.ctx, s.org_id);
  next();
}

export async function attachOrg(ctx, orgId) {
  const m = await one(`SELECT m.*, r.permissions, r.key AS role_key, r.name AS role_name, r.level, o.name AS org_name, o.status AS org_status, o.settings AS org_settings
    FROM memberships m JOIN roles r ON r.id=m.role_id JOIN organisations o ON o.id=m.org_id
    WHERE m.org_id=$1 AND m.user_id=$2 AND m.status='active'`, [orgId, ctx.user.id]);
  if (!m || m.org_status !== 'active') { ctx.orgId = null; ctx.membership = null; ctx.permissions = new Set(); return; }
  ctx.orgId = orgId;
  ctx.membership = m;
  ctx.permissions = new Set(m.permissions || []);
  // Organisation setting: auditors may download when an admin allows it.
  if (m.role_key === 'auditor' && m.org_settings?.auditorsCanExport) ctx.permissions.add('report.export');
  const teams = await many('SELECT team_id FROM team_members WHERE user_id=$1 AND org_id=$2', [ctx.user.id, orgId]);
  ctx.teamIds = new Set(teams.map((t) => t.team_id));
}

export function requireAuth(req, _res, next) {
  if (!req.ctx?.user) return next(unauthorized());
  next();
}

export function requireOrg(req, _res, next) {
  if (!req.ctx?.user) return next(unauthorized());
  if (!req.ctx.orgId) return next(new AppError(403, 'Choose an organisation workspace to continue.', 'no_organisation'));
  next();
}

export const requirePerm = (...perms) => (req, _res, next) => {
  if (!req.ctx?.orgId) return next(unauthorized());
  if (!perms.every((p) => has(req.ctx, p))) return next(forbidden('Your role does not allow this action.'));
  next();
};

export function requirePlatformAdmin(req, _res, next) {
  if (!req.ctx?.user?.is_platform_admin) return next(forbidden());
  next();
}

/** Simple CSRF defence: state-changing requests must carry our custom header. */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-requested-with'] !== 'PharmacoRAG') return next(forbidden('Request blocked for your security. Please refresh the page.'));
  next();
}

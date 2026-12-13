import { q, one, many } from '../db/index.js';
import { sha256, randomToken, unauthorized } from '../lib/util.js';
import { attachOrg } from './session.js';

/**
 * Agent access tokens. A person creates one for an outside AI agent (Claude, an IDE
 * assistant, another company's agent) so it can use PharmacoRAG through MCP or A2A.
 *
 * A token acts for the person who created it, inside one organisation, and can never do
 * more than that person's role allows. On top of that it is limited to:
 *   read     — list investigations the person can see and read their briefs
 *   propose  — open a draft investigation with a proposed plan
 * Agents can never confirm a plan, start a run, edit a brief, review or approve.
 * Those steps stay with people in the app, so a person is always in charge.
 */
export const AGENT_SCOPES = {
  read: 'Read investigations you can see, and their briefs',
  propose: 'Propose new investigations (a person still confirms the plan)',
};
const SCOPE_PERMISSIONS = {
  read: ['investigation.view_all'],
  propose: ['investigation.create'],
};
export const TOKEN_PREFIX = 'prag_';

export async function createAgentToken(ctx, { name, scopes, days }) {
  const secret = `${TOKEN_PREFIX}${randomToken(24)}`;
  const expires = days ? new Date(Date.now() + days * 86400e3) : null;
  const row = await one(`INSERT INTO agent_tokens (org_id, user_id, name, prefix, token_hash, scopes, expires_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, name, prefix, scopes, created_at, expires_at`,
  [ctx.orgId, ctx.user.id, name, secret.slice(0, 10), sha256(secret), JSON.stringify(scopes), expires]);
  return { ...row, token: secret };
}

export const listAgentTokens = (ctx) => many(`SELECT id, name, prefix, scopes, created_at, expires_at, last_used_at, revoked_at
  FROM agent_tokens WHERE user_id=$1 AND org_id=$2 ORDER BY created_at DESC`, [ctx.user.id, ctx.orgId]);

export const revokeAgentToken = (ctx, id) => one(`UPDATE agent_tokens SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND org_id=$3 AND revoked_at IS NULL RETURNING id, name`,
  [id, ctx.user.id, ctx.orgId]);

/**
 * Build a request context from "Authorization: Bearer prag_…".
 * Returns null when no token is given; throws when a token is given but not valid.
 */
export async function agentContext(authHeader, ip) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(authHeader || ''));
  if (!m || !m[1].startsWith(TOKEN_PREFIX)) return null;
  const t = await one(`SELECT * FROM agent_tokens WHERE token_hash=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`, [sha256(m[1])]);
  if (!t) throw unauthorized('This agent token is not valid, has expired or was revoked.');
  const user = await one(`SELECT id, email, name, is_platform_admin, mfa_enabled, status, preferences FROM users WHERE id=$1`, [t.user_id]);
  if (!user || user.status !== 'active') throw unauthorized('The person who created this agent token no longer has access.');
  const ctx = { ip, user: { ...user, is_platform_admin: false } };
  await attachOrg(ctx, t.org_id);
  if (!ctx.orgId) throw unauthorized('The person who created this agent token is no longer a member of the organisation.');
  // Never more than the person's own role, and only what the token's scopes allow.
  const allowed = new Set((t.scopes || []).flatMap((s) => SCOPE_PERMISSIONS[s] || []));
  ctx.permissions = new Set([...ctx.permissions].filter((p) => allowed.has(p)));
  ctx.agent = { tokenId: t.id, name: t.name, scopes: t.scopes || [] };
  if (!t.last_used_at || Date.now() - new Date(t.last_used_at).getTime() > 60e3) q('UPDATE agent_tokens SET last_used_at=now() WHERE id=$1', [t.id]).catch(() => {});
  return ctx;
}

export const hasScope = (ctx, scope) => !!ctx?.agent?.scopes?.includes(scope);

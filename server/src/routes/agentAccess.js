import { Router } from 'express';
import { z } from 'zod';
import { parse, notFound, badRequest } from '../lib/util.js';
import { requireOrg } from '../auth/session.js';
import { has } from '../permissions/index.js';
import { audit } from '../services/audit.js';
import { AGENT_SCOPES, createAgentToken, listAgentTokens, revokeAgentToken } from '../auth/agentTokens.js';
import { config } from '../config.js';
import { searchDirectory } from '../services/wellknown.js';

/** Agent access: personal tokens for outside AI agents, and the public agent directory. */
const r = Router();
r.use(requireOrg);

r.get('/tokens', async (req, res) => {
  res.json({
    tokens: await listAgentTokens(req.ctx),
    scopes: Object.entries(AGENT_SCOPES).map(([key, label]) => ({ key, label, allowed: key !== 'propose' || has(req.ctx, 'investigation.create') })),
    endpoints: { mcp: `${config.publicUrl}/mcp`, a2a: `${config.publicUrl}/a2a`, agentCard: `${config.publicUrl}/.well-known/agent-card.json` },
  });
});

r.post('/tokens', async (req, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(2, 'Give the token a name, such as the agent it is for.').max(80),
    scopes: z.array(z.enum(Object.keys(AGENT_SCOPES))).min(1, 'Choose at least one permission.'),
    days: z.number().int().min(1).max(365).nullable().optional(),
  }), req.body);
  if (b.scopes.includes('propose') && !has(req.ctx, 'investigation.create')) throw badRequest('Your role cannot start investigations, so this token cannot propose them.');
  const t = await createAgentToken(req.ctx, { name: b.name, scopes: [...new Set(b.scopes)], days: b.days ?? 90 });
  await audit(req.ctx, 'agent_token.created', { objectType: 'agent_token', objectId: t.id, summary: `Agent token "${t.name}" created (${t.scopes.join(', ')})`, details: { scopes: t.scopes, expiresAt: t.expires_at } });
  res.status(201).json(t);
});

r.delete('/tokens/:id', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw notFound();
  const t = await revokeAgentToken(req.ctx, req.params.id);
  if (!t) throw notFound('Token not found or already revoked.');
  await audit(req.ctx, 'agent_token.revoked', { objectType: 'agent_token', objectId: t.id, summary: `Agent token "${t.name}" revoked` });
  res.json({ ok: true });
});

/** Related agents and MCP servers from the Wellknown index, for extending an investigation team. */
r.get('/directory', async (req, res) => {
  const q = String(req.query.q || 'pharmacovigilance drug safety').slice(0, 120);
  res.json(await searchDirectory(q));
});

export default r;

import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { SERVER_INFO } from '../mcp/server.js';
import * as tools from '../mcp/signalTools.js';
import { heuristicInterpretation } from '../pipeline/plan.js';

/**
 * Agent-to-agent (A2A) interface and discovery files.
 *  - GET  /.well-known/agent-card.json  (and /.well-known/agent.json): A2A Agent Card, crawled by
 *         agent directories such as Wellknown (https://wellknown.network).
 *  - POST /a2a  JSON-RPC 2.0, method "message/send": a plain-language request
 *         ("screen: carbamazepine | Stevens-Johnson syndrome") answered synchronously.
 *  - GET  /.well-known/wellknown-verify.txt: ownership proof for claiming the Wellknown listing.
 */
export function agentCard() {
  const base = config.publicUrl;
  return {
    name: 'PharmacoRAG',
    description: 'Evidence-grounded drug safety (pharmacovigilance) agent. Screens medicine–reaction pairs in FDA adverse event reports with tested statistics (ROR, PRR, 95% ranges), independently re-calculated; finds supporting and contradicting literature; reads product labels and India (CDSCO/PvPI) regulatory actions. Every figure carries its method and inputs; people review and sign off.',
    url: `${base}/a2a`,
    version: SERVER_INFO.version,
    protocolVersion: '0.3.0',
    preferredTransport: 'JSONRPC',
    documentationUrl: `${base}/welcome#agents`,
    provider: { organization: 'PharmacoRAG', url: base },
    iconUrl: `${base}/brand/favicon.png`,
    capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['application/json', 'text/plain'],
    skills: [
      { id: 'screen_signal', name: 'Screen a medicine–reaction pair', description: 'FDA report counts, reporting odds ratio and proportional reporting ratio with 95% ranges, seriousness, trend and data-quality warnings, re-calculated independently.',
        tags: ['pharmacovigilance', 'drug-safety', 'faers', 'disproportionality', 'healthcare'], examples: ['screen: carbamazepine | Stevens-Johnson syndrome', 'Is liver injury reported more than expected with nimesulide?'] },
      { id: 'counter_evidence', name: 'Find evidence against an association', description: 'PubMed searches aimed at confounding and controlled comparisons that contradict or limit a suspected association.',
        tags: ['literature', 'pubmed', 'evidence'], examples: ['counter: pioglitazone | bladder cancer'] },
      { id: 'label_warnings', name: 'Product label warnings', description: 'Current US label sections and whether the reaction is mentioned (expectedness).',
        tags: ['dailymed', 'label'], examples: ['label: valproate | pancreatitis'] },
      { id: 'india_regulatory', name: 'India regulatory actions', description: 'CDSCO/PvPI actions and WHO alerts recorded for a medicine.',
        tags: ['india', 'cdsco', 'pvpi', 'regulatory'], examples: ['india: nimesulide'] },
    ],
    additionalInterfaces: [
      { transport: 'JSONRPC', url: `${base}/a2a` },
      { transport: 'MCP', url: `${base}/mcp` },
    ],
  };
}

/** "skill: medicine | reaction" or free text → { skill, medicine, reaction }. */
export function parseRequest(text) {
  const t = String(text || '').trim().slice(0, 600);
  const m = /^(screen|counter|label|india|resolve)\s*:\s*(.+)$/i.exec(t);
  if (m) {
    const [med, react] = m[2].split('|').map((s) => s.trim());
    return { skill: m[1].toLowerCase(), medicine: med, reaction: react || undefined };
  }
  const h = heuristicInterpretation(t);
  const skill = /\b(against|contradict|no association|counter)\b/i.test(t) ? 'counter' : /\blabel\b/i.test(t) ? 'label' : /\b(cdsco|pvpi|india[n]? (ban|action|regulat))/i.test(t) ? 'india' : 'screen';
  return { skill, medicine: h.drugs[0], reaction: h.events[0]?.phrase || h.events[0] || undefined };
}

function summarise(skill, r) {
  if (skill === 'screen') {
    if (!r.found) return r.message;
    const f = r.figures;
    return [`${r.scope}.`, `${f.reports?.display} matching FDA reports.`, f.reportingOddsRatio ? `Reporting odds ratio ${f.reportingOddsRatio.display}.` : '',
      r.screening?.evansCriteria ? 'Meets the Evans screening criteria.' : 'Does not meet the Evans screening criteria.',
      r.independentCheck ? r.independentCheck.message : '', 'Reports cannot show causation; a qualified reviewer must decide.'].filter(Boolean).join(' ');
  }
  if (skill === 'counter') return `${r.articles.length} articles found by searches for evidence against or limiting the association (${r.matching} matching).`;
  if (skill === 'label') return r.found ? `US label effective ${r.effective || 'date not stated'}; reaction ${r.reactionInLabel === null ? 'not specified' : r.reactionInLabel ? 'is mentioned' : 'is not mentioned'}.` : r.message;
  if (skill === 'india') return r.actions.length ? r.actions.map((a) => `${a.date}: ${a.title}`).join('; ') : r.note;
  return JSON.stringify(r).slice(0, 300);
}

async function handle(text) {
  const q = parseRequest(text);
  if (!q.medicine) return { text: 'Name a medicine, e.g. "screen: carbamazepine | Stevens-Johnson syndrome".', data: null };
  const r = q.skill === 'counter' ? await tools.searchLiterature({ medicine: q.medicine, reaction: q.reaction, focus: 'counter' })
    : q.skill === 'label' ? await tools.labelWarnings(q)
      : q.skill === 'india' ? await tools.indiaRegulatoryActions(q)
        : q.skill === 'resolve' ? await tools.resolveMedicine({ name: q.medicine })
          : await tools.screenSignal(q, { reproduce: true });
  return { text: summarise(q.skill, r), data: { skill: q.skill, request: q, result: r } };
}

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export const wellKnown = Router();
wellKnown.get(['/agent-card.json', '/agent.json'], (_req, res) => res.set('Cache-Control', 'public, max-age=300').json(agentCard()));
wellKnown.get('/wellknown-verify.txt', (_req, res) => {
  if (!config.wellknown.verifyToken) return res.status(404).type('text/plain').send('Not configured');
  res.type('text/plain').send(`${config.wellknown.verifyToken}\n`);
});
wellKnown.get('/mcp.json', (_req, res) => res.json({ name: SERVER_INFO.name, title: SERVER_INFO.title, version: SERVER_INFO.version, transport: 'streamable-http', url: `${config.publicUrl}/mcp`, auth: 'optional bearer agent token (prag_…) for workspace tools' }));

export const a2aRouter = Router();
a2aRouter.use(rateLimit({ windowMs: 60e3, limit: 30, standardHeaders: true, legacyHeaders: false }));
a2aRouter.post('/', async (req, res) => {
  const { id, method, params, jsonrpc } = req.body || {};
  if (jsonrpc !== '2.0' || !method) return res.json(rpcError(id, -32600, 'Invalid request'));
  if (method === 'tasks/get' || method === 'tasks/cancel') return res.json(rpcError(id, -32001, 'Task not found: tasks complete synchronously'));
  if (method !== 'message/send') return res.json(rpcError(id, -32601, `Method not found: ${method}`));
  const parts = params?.message?.parts || [];
  const text = parts.filter((p) => p.kind === 'text' || p.type === 'text').map((p) => p.text).join(' ');
  if (!text.trim()) return res.json(rpcError(id, -32602, 'Send a text part with the request.'));
  try {
    const out = await handle(text);
    const reply = { kind: 'message', role: 'agent', messageId: crypto.randomUUID(), contextId: params?.message?.contextId || crypto.randomUUID(),
      parts: [{ kind: 'text', text: out.text }, ...(out.data ? [{ kind: 'data', data: out.data }] : [])] };
    res.json({ jsonrpc: '2.0', id, result: reply });
  } catch (e) {
    res.json(rpcError(id, -32603, e.message || 'Internal error'));
  }
});

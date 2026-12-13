import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { one, many } from '../db/index.js';
import { agentContext, hasScope } from '../auth/agentTokens.js';
import { visibleInvestigationsSql, has } from '../permissions/index.js';
import { createInvestigation, CreateInvestigation, loadInvestigation } from '../routes/investigations.js';
import { config } from '../config.js';
import * as tools from './signalTools.js';

/**
 * PharmacoRAG as an MCP server (Streamable HTTP, stateless) at POST /mcp.
 *
 * Public tools need no account and use only public sources: any agent can screen a
 * medicine–reaction pair, map reactions to reported terms, search for (counter-)evidence,
 * read label warnings and India regulatory actions.
 *
 * Workspace tools need an agent token (Authorization: Bearer prag_…) created by a person
 * under Account → Agent access. They act for that person and never beyond it: agents can
 * read briefs and propose investigations, but only people confirm plans and sign off.
 */
export const SERVER_INFO = { name: 'pharmacorag', title: 'PharmacoRAG — drug safety evidence', version: '2.1.0' };

const INSTRUCTIONS = `PharmacoRAG gives evidence-grounded pharmacovigilance tools.
Use screen_signal for "is reaction X reported with medicine Y more than expected" questions; map_reaction_terms first if unsure how the reaction is coded.
Use search_literature with focus "counter" to look for evidence against an association, not only for it.
Every figure is calculated by tested code and carries its method and inputs. Always pass on the caveats: reports cannot show causation, and findings need review by a qualified person.
With an agent token you can also read investigations and propose new ones; a person must confirm the plan in PharmacoRAG before anything runs, and only people can approve a brief.`;

const json = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data });
const fail = (message) => ({ isError: true, content: [{ type: 'text', text: message }] });
const guard = (fn) => async (args) => {
  try { return json(await fn(args)); } catch (e) { return fail(e.message || 'The tool could not complete.'); }
};

const medicine = z.string().trim().min(2).max(80).describe('Medicine name: generic, US or Indian brand (e.g. "Tegretol", "Dolo 650", "carbamazepine")');
const reaction = z.string().trim().min(3).max(120).describe('Reaction in plain words or as a MedDRA term (e.g. "severe skin reactions", "Stevens-Johnson syndrome")');
const readOnly = { readOnlyHint: true, openWorldHint: true };

const appLink = (id) => `${config.appUrl.replace(/\/$/, '')}/investigations/${id}`;

export function buildMcpServer(ctx) {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

  server.registerTool('screen_signal', {
    title: 'Screen a medicine–reaction pair',
    description: 'Counts FDA adverse event reports for a medicine and reaction and calculates the reporting odds ratio and proportional reporting ratio (95% ranges, chi-squared), seriousness, trend, comparator ratios, data-quality warnings and India regulatory actions. Optionally re-calculates the ratios independently in an isolated sandbox.',
    inputSchema: {
      medicine, reaction: reaction.optional(),
      country: z.string().length(2).optional().describe('ISO country code to restrict reports to, e.g. "IN"'),
      from_year: z.number().int().min(2004).max(2100).optional(), to_year: z.number().int().min(2004).max(2100).optional(),
      comparator: z.string().trim().min(2).max(80).optional().describe('A comparison medicine'),
      independent_check: z.boolean().optional().describe('Re-calculate the ratios with a second implementation (Sandcovery sandbox when configured)'),
    },
    annotations: readOnly,
  }, guard((a) => tools.screenSignal(a, { reproduce: !!a.independent_check })));

  server.registerTool('map_reaction_terms', {
    title: 'Map a reaction to reported terms',
    description: 'Turns a plain-language reaction into the MedDRA preferred terms actually used in FDA reports for this medicine, with report counts.',
    inputSchema: { medicine, reaction },
    annotations: readOnly,
  }, guard(tools.mapReactionTerms));

  server.registerTool('resolve_medicine', {
    title: 'Recognise a medicine name',
    description: 'Resolves brand names (including Indian brands), misspellings and variants to active ingredients.',
    inputSchema: { name: medicine },
    annotations: readOnly,
  }, guard(tools.resolveMedicine));

  server.registerTool('search_literature', {
    title: 'Search the literature (including counter-evidence)',
    description: 'Searches PubMed for a medicine and reaction. focus "counter" runs searches aimed at evidence that contradicts, limits or explains away the association (confounding, controlled comparisons).',
    inputSchema: { medicine, reaction: reaction.optional(), focus: z.enum(['all', 'counter']).default('all'), from_year: z.number().int().min(1950).max(2100).optional(), limit: z.number().int().min(1).max(10).default(6) },
    annotations: readOnly,
  }, guard(tools.searchLiterature));

  server.registerTool('label_warnings', {
    title: 'Read the product label',
    description: 'Reads the current US product label (DailyMed) and shows the warning, contraindication and adverse-reaction sections, and whether the reaction is mentioned (expectedness).',
    inputSchema: { medicine, reaction: reaction.optional() },
    annotations: readOnly,
  }, guard(tools.labelWarnings));

  server.registerTool('india_regulatory_actions', {
    title: 'India regulatory actions',
    description: 'CDSCO/PvPI actions and WHO alerts recorded for a medicine (curated from public notices, with links to the official sites).',
    inputSchema: { medicine },
    annotations: { readOnlyHint: true },
  }, guard(tools.indiaRegulatoryActions));

  server.registerTool('compute_disproportionality', {
    title: 'Calculate ROR and PRR from counts',
    description: 'Reporting odds ratio and proportional reporting ratio with 95% ranges and Yates chi-squared from a 2×2 table of report counts.',
    inputSchema: {
      a: z.number().int().min(0).describe('Reports with the medicine and the reaction'),
      drug_total: z.number().int().min(0).describe('All reports with the medicine'),
      event_total: z.number().int().min(0).describe('All reports with the reaction'),
      all_total: z.number().int().min(1).describe('All reports in the database'),
    },
    annotations: { readOnlyHint: true },
  }, guard(async (a) => tools.computeDisproportionality(a)));

  // ── Workspace tools (agent token) ──────────────────────────────────────────
  const needs = (scope) => {
    if (!ctx) throw new Error('This tool needs an agent token. Create one in PharmacoRAG under Account → Agent access and send it as "Authorization: Bearer prag_…".');
    if (!hasScope(ctx, scope)) throw new Error(`This agent token does not allow "${scope}".`);
  };

  server.registerTool('list_investigations', {
    title: 'List investigations',
    description: 'Investigations the token owner can see, with status, suggested priority and overall assessment. Needs an agent token with "read".',
    inputSchema: { status: z.enum(['draft', 'in_progress', 'pending_review', 'changes_requested', 'reviewed']).optional(), limit: z.number().int().min(1).max(50).default(20) },
    annotations: { readOnlyHint: true },
  }, guard(async ({ status, limit }) => {
    needs('read');
    const params = [];
    const where = [visibleInvestigationsSql(ctx, params), `i.status <> 'archived'`];
    if (status) { params.push(status); where.push(`i.status = $${params.length}`); }
    params.push(limit);
    const rows = await many(`SELECT i.id, i.ref, i.title, i.status, i.priority, i.attention->>'level' AS suggested_priority, i.updated_at, i.plan->>'summary' AS scope,
        (SELECT content->'assessment'->>'label' FROM briefs b WHERE b.investigation_id=i.id ORDER BY version DESC LIMIT 1) AS assessment
      FROM investigations i WHERE ${where.join(' AND ')} ORDER BY i.updated_at DESC LIMIT $${params.length}`, params);
    return { investigations: rows.map((r) => ({ ...r, link: appLink(r.id) })) };
  }));

  server.registerTool('get_brief', {
    title: 'Read an investigation brief',
    description: 'The latest brief of an investigation: assessment, statements with their cited sources, verification results and review status. Needs an agent token with "read".',
    inputSchema: { investigation: z.string().trim().min(3).max(60).describe('Investigation reference (e.g. "INV-2026-0015") or id') },
    annotations: { readOnlyHint: true },
  }, guard(async ({ investigation }) => {
    needs('read');
    const row = /^[0-9a-f-]{36}$/i.test(investigation) ? { id: investigation }
      : await one('SELECT id FROM investigations WHERE org_id=$1 AND upper(ref)=upper($2)', [ctx.orgId, investigation]);
    if (!row) throw new Error('Investigation not found.');
    const { inv } = await loadInvestigation(ctx, row.id);
    const b = await one('SELECT version, origin, content, verification, created_at FROM briefs WHERE investigation_id=$1 ORDER BY version DESC LIMIT 1', [inv.id]);
    const signedOff = inv.status === 'reviewed';
    return {
      ref: inv.ref, title: inv.title, status: inv.status, scope: inv.plan?.summary, link: appLink(inv.id),
      reviewStatus: signedOff ? 'Signed off by a reviewer' : 'Not yet signed off — treat as a draft for a person to review',
      brief: b ? { version: b.version, createdAt: b.created_at, assessment: b.content?.assessment || null, sections: b.content?.sections || [], verification: b.verification, attention: b.content?.attention || null } : null,
      caveats: tools.CAVEATS,
    };
  }));

  server.registerTool('propose_investigation', {
    title: 'Propose an investigation',
    description: 'Opens a draft investigation from a safety question and returns the proposed plan (medicine, reaction terms, period, sources) and a link. Nothing runs until a person checks and confirms the plan in PharmacoRAG. Needs an agent token with "propose".',
    inputSchema: {
      question: z.string().trim().min(8).max(2000).describe('The safety question in plain words. Do not include patient names or identifiers.'),
      priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, guard(async ({ question, priority }) => {
    needs('propose');
    if (!has(ctx, 'investigation.create')) throw new Error('The person who created this token cannot start investigations.');
    const b = CreateInvestigation.parse({ question, priority });
    const created = await createInvestigation(ctx, b);
    return {
      ref: created.ref, link: appLink(created.id), status: 'draft — waiting for a person to confirm the plan',
      proposedPlan: { summary: created.plan.summary, medicines: created.plan.drugs.map((d) => d.display || d.name), reactions: created.plan.events.map((e) => ({ phrase: e.phrase, terms: e.terms })), period: created.plan.window, geography: created.plan.geography, clarificationsNeeded: created.plan.clarifications.map((c) => c.message) },
      personalInfoHidden: created.personalInfoHidden,
      next: 'Share the link with the person responsible. They confirm or edit the plan, and the agent team runs; the brief then goes through human review and sign-off.',
    };
  }));

  server.registerPrompt('signal_review', {
    title: 'Balanced signal review',
    description: 'Review a medicine–reaction pair using figures, labels, regulatory actions and counter-evidence.',
    argsSchema: { medicine: z.string(), reaction: z.string() },
  }, ({ medicine: m, reaction: r }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: `Review whether "${r}" with ${m} needs attention. 1) map_reaction_terms; 2) screen_signal with independent_check; 3) label_warnings; 4) india_regulatory_actions; 5) search_literature focus "all" and focus "counter". Then summarise what supports, what contradicts and what is uncertain, citing each figure's method and each article's PMID. End with the caveats and say a qualified reviewer must decide.` } }],
  }));

  return server;
}

export const mcpRouter = Router();
mcpRouter.use(rateLimit({ windowMs: 60e3, limit: 60, standardHeaders: true, legacyHeaders: false, message: { jsonrpc: '2.0', error: { code: -32000, message: 'Too many requests; slow down.' }, id: null } }));

mcpRouter.post('/', async (req, res) => {
  let ctx = null;
  try { ctx = await agentContext(req.headers.authorization, req.ip); } catch (e) {
    return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: e.message }, id: req.body?.id ?? null });
  }
  const server = buildMcpServer(ctx);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error('[mcp]', e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
  }
});

const notAllowed = (_req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: this server is stateless, use POST.' }, id: null });
mcpRouter.get('/', notAllowed);
mcpRouter.delete('/', notAllowed);

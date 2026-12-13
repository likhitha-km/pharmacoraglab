import { Router } from 'express';
import { z } from 'zod';
import { q, one, many } from '../db/index.js';
import { parse, notFound, titleCase, forbidden } from '../lib/util.js';
import { requireOrg, requirePerm, requirePlatformAdmin, requireAuth } from '../auth/session.js';
import { visibleInvestigationsSql, has } from '../permissions/index.js';
import { audit } from '../services/audit.js';
import { aiStatus } from '../services/llm.js';
import { embeddingsReady } from '../services/embeddings.js';
import { resolveDrug } from '../pipeline/plan.js';
import * as fda from '../sources/openfda.js';
import * as epmc from '../sources/europepmc.js';
import * as pubmed from '../sources/pubmed.js';
import { INDIA_REGULATORY } from '../data/india_regulatory.js';
import { displayName } from '../data/terminology.js';
import { breakdown } from '../pipeline/analytics.js';

import { reproducibilityMode } from '../agents/reproducibility.js';

const r = Router();

// ─── Source status (plain language) ─────────────────────────────────────────
const SOURCE_LABEL = { openfda: 'FDA adverse event reports and US labels', europepmc: 'Scientific literature (Europe PMC)', rxnav: 'Drug name dictionary (US National Library of Medicine)', pubmed: 'Scientific literature (PubMed)' };
r.get('/sources/status', requireAuth, async (_req, res) => {
  const rows = await many('SELECT * FROM source_health');
  const by = new Map(rows.map((x) => [x.source, x]));
  const sources = Object.entries(SOURCE_LABEL).map(([key, label]) => {
    const h = by.get(key);
    let status = h ? h.status : 'not yet used';
    if (h && h.status === 'available' && Date.now() - new Date(h.last_success_at).getTime() > 7 * 86400e3) status = 'not checked recently';
    return { key, label, status, lastSuccess: h?.last_success_at || null, lastProblem: h?.last_error_at || null };
  });
  sources.push({ key: 'india', label: 'India regulatory actions (curated)', status: 'available', detail: `${INDIA_REGULATORY.length} recorded actions` });
  const ai = aiStatus();
  res.json({
    sources,
    writing: { status: !ai.configured ? 'off' : ai.ok === false ? 'unavailable' : 'available',
      note: !ai.configured ? 'Briefs are built from figures and source passages only.' : ai.ok === false ? 'Written summaries are temporarily unavailable; briefs fall back to figures and passages.' : 'Written summaries and statement checking are on.' },
    meaningSearch: embeddingsReady() ? 'available' : 'starting',
    reproducibility: { mode: reproducibilityMode(),
      note: { sandcovery: 'Every reporting ratio is re-calculated by a second, independent implementation in an isolated Sandcovery sandbox.',
        local: 'Every reporting ratio is re-calculated by a second, independent implementation using Python on this server (add a Sandcovery key to isolate it).',
        off: 'Independent re-calculation is off.' }[reproducibilityMode()] },
    writingProvider: ai.configured ? ai.provider : null,
  });
});

r.use(requireOrg);

// ─── Dashboard ──────────────────────────────────────────────────────────────
r.get('/dashboard', async (req, res) => {
  const params = [];
  const vis = visibleInvestigationsSql(req.ctx, params);
  const counts = await one(`SELECT
      count(*) FILTER (WHERE i.status IN ('draft','in_progress','changes_requested'))::int AS active,
      count(*) FILTER (WHERE i.status='pending_review')::int AS pending_review,
      count(*) FILTER (WHERE i.status='reviewed')::int AS reviewed,
      count(*) FILTER (WHERE i.attention->>'level'='high' AND i.status NOT IN ('reviewed','archived'))::int AS attention,
      count(*) FILTER (WHERE i.watch_enabled)::int AS watching,
      count(*) FILTER (WHERE i.due_date < current_date AND i.status NOT IN ('reviewed','archived'))::int AS overdue
    FROM investigations i WHERE ${vis}`, params);
  const p2 = [];
  const recent = await many(`SELECT i.id, i.ref, i.title, i.status, i.run_state, i.priority, i.attention, i.updated_at, i.due_date, u.name AS owner_name,
      (SELECT content->'assessment'->>'label' FROM briefs b WHERE b.investigation_id=i.id ORDER BY version DESC LIMIT 1) AS assessment
    FROM investigations i JOIN users u ON u.id=i.owner_id WHERE ${visibleInvestigationsSql(req.ctx, p2)} AND i.status <> 'archived' ORDER BY i.updated_at DESC LIMIT 8`, p2);
  const p3 = [];
  const attention = await many(`SELECT i.id, i.ref, i.title, i.attention, i.priority, i.status FROM investigations i
    WHERE ${visibleInvestigationsSql(req.ctx, p3)} AND i.attention->>'level'='high' AND i.status NOT IN ('reviewed','archived') ORDER BY i.updated_at DESC LIMIT 5`, p3);
  const myReviews = await many(`SELECT i.id, i.ref, i.title, i.due_date, i.priority FROM investigations i JOIN investigation_members m ON m.investigation_id=i.id
    WHERE i.org_id=$1 AND m.user_id=$2 AND m.role='reviewer' AND i.status='pending_review' ORDER BY i.due_date NULLS LAST LIMIT 6`, [req.ctx.orgId, req.ctx.user.id]);
  const p4 = [];
  const drugs = await many(`SELECT COALESCE(d->>'display', initcap(d->>'name')) AS drug, count(*)::int AS n FROM investigations i, jsonb_array_elements(COALESCE(i.plan->'drugs','[]'::jsonb)) d
    WHERE ${visibleInvestigationsSql(req.ctx, p4)} GROUP BY 1 ORDER BY n DESC LIMIT 8`, p4);
  const p5 = [];
  const visA = visibleInvestigationsSql(req.ctx, p5); // $1 is the organisation
  const activity = await many(`SELECT a.summary, a.action, a.created_at, u.name AS actor FROM audit_events a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.org_id = $1::uuid AND a.object_type='investigation' AND a.object_id IN (SELECT i.id::text FROM investigations i WHERE ${visA})
    ORDER BY a.seq DESC LIMIT 10`, p5);
  // Reactions being investigated, and new investigations per week (last 8 weeks).
  const p6 = [];
  const reactions = await many(`SELECT lower(e->>'phrase') AS reaction, count(*)::int AS n FROM investigations i, jsonb_array_elements(COALESCE(i.plan->'events','[]'::jsonb)) e
    WHERE ${visibleInvestigationsSql(req.ctx, p6)} AND i.status <> 'archived' AND COALESCE(e->>'phrase','') <> '' GROUP BY 1 ORDER BY n DESC, 1 LIMIT 8`, p6);
  const p7 = [];
  const weeks = await many(`SELECT to_char(date_trunc('week', i.created_at), 'YYYY-MM-DD') AS wk, count(*)::int AS opened,
      count(*) FILTER (WHERE i.attention->>'level'='high')::int AS flagged
    FROM investigations i WHERE ${visibleInvestigationsSql(req.ctx, p7)} AND i.created_at >= date_trunc('week', now()) - interval '7 weeks' GROUP BY 1`, p7);
  const byWeek = new Map(weeks.map((w) => [w.wk, w]));
  const trend = [];
  const monday = new Date(); monday.setUTCHours(0, 0, 0, 0); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  for (let i = 7; i >= 0; i--) {
    const d = new Date(monday); d.setUTCDate(d.getUTCDate() - i * 7);
    const key = d.toISOString().slice(0, 10);
    trend.push({ week: key, opened: byWeek.get(key)?.opened || 0, flagged: byWeek.get(key)?.flagged || 0 });
  }
  res.json({ counts, recent, attention, myReviews, drugs, activity, reactions, trend });
});

// ─── Search history (per person, per organisation) ───
r.get('/search/history', async (req, res) => {
  res.json(await many(`SELECT query, max(created_at) AS last FROM search_history WHERE org_id=$1 AND user_id=$2 GROUP BY query ORDER BY last DESC LIMIT 8`,
    [req.ctx.orgId, req.ctx.user.id]));
});
r.post('/search/history', async (req, res) => {
  const b = parse(z.object({ query: z.string().trim().min(2).max(160) }), req.body);
  await q('INSERT INTO search_history (org_id, user_id, query) VALUES ($1,$2,$3)', [req.ctx.orgId, req.ctx.user.id, b.query]);
  await q(`DELETE FROM search_history WHERE org_id=$1 AND user_id=$2 AND id NOT IN (SELECT id FROM search_history WHERE org_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 50)`,
    [req.ctx.orgId, req.ctx.user.id]);
  res.json({ ok: true });
});
r.delete('/search/history', async (req, res) => {
  await q('DELETE FROM search_history WHERE org_id=$1 AND user_id=$2', [req.ctx.orgId, req.ctx.user.id]);
  res.json({ ok: true });
});

// ─── Global search ──────────────────────────────────────────────────────────
r.get('/search', async (req, res) => {
  const term = String(req.query.q || '').trim();
  if (term.length < 2) return res.json({ investigations: [], evidence: [], documents: [] });
  const like = `%${term.toLowerCase()}%`;
  const p1 = [];
  const vis = visibleInvestigationsSql(req.ctx, p1);
  p1.push(like);
  const investigations = await many(`SELECT i.id, i.ref, i.title, i.status, i.plan->>'summary' AS scope FROM investigations i
    WHERE ${vis} AND (lower(i.title) LIKE $${p1.length} OR lower(i.ref) LIKE $${p1.length} OR lower(i.question) LIKE $${p1.length} OR lower(i.plan::text) LIKE $${p1.length})
    ORDER BY i.updated_at DESC LIMIT 10`, p1);
  const p2 = [];
  const vis2 = visibleInvestigationsSql(req.ctx, p2);
  p2.push(like);
  const evidence = await many(`SELECT e.investigation_id, e.ref, e.title, e.source_kind, e.stance, i.ref AS inv_ref FROM evidence_items e JOIN investigations i ON i.id=e.investigation_id
    WHERE ${vis2} AND e.run_id = i.current_run_id AND e.included AND lower(e.title) LIKE $${p2.length} ORDER BY e.created_at DESC LIMIT 10`, p2);
  const documents = await many(`SELECT id, title, source_kind, source_name, published_at FROM documents WHERE (org_id IS NULL OR org_id=$1) AND archived_at IS NULL AND lower(title) LIKE $2 ORDER BY retrieved_at DESC LIMIT 10`, [req.ctx.orgId, like]);
  res.json({ investigations, evidence, documents });
});

r.get('/saved-searches', async (req, res) => {
  res.json(await many('SELECT * FROM saved_searches WHERE org_id=$1 AND user_id=$2 ORDER BY created_at DESC', [req.ctx.orgId, req.ctx.user.id]));
});
r.post('/saved-searches', async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), filters: z.record(z.string(), z.any()) }), req.body);
  res.status(201).json(await one('INSERT INTO saved_searches (org_id, user_id, name, filters) VALUES ($1,$2,$3,$4) RETURNING *', [req.ctx.orgId, req.ctx.user.id, b.name, JSON.stringify(b.filters)]));
});
r.delete('/saved-searches/:id', async (req, res) => {
  await q('DELETE FROM saved_searches WHERE id=$1 AND org_id=$2 AND user_id=$3', [req.params.id, req.ctx.orgId, req.ctx.user.id]);
  res.json({ ok: true });
});

// ─── Notifications ──────────────────────────────────────────────────────────
r.get('/notifications', async (req, res) => {
  const rows = await many('SELECT * FROM notifications WHERE org_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 60', [req.ctx.orgId, req.ctx.user.id]);
  res.json({ items: rows, unread: rows.filter((x) => !x.read_at).length });
});
r.get('/notifications/unread', async (req, res) => {
  const row = await one('SELECT count(*)::int AS n FROM notifications WHERE org_id=$1 AND user_id=$2 AND read_at IS NULL', [req.ctx.orgId, req.ctx.user.id]);
  res.json({ unread: row.n });
});
r.post('/notifications/read', async (req, res) => {
  const b = parse(z.object({ ids: z.array(z.string().uuid()).optional() }), req.body);
  if (b.ids?.length) await q('UPDATE notifications SET read_at=now() WHERE org_id=$1 AND user_id=$2 AND $3::jsonb ? id::text', [req.ctx.orgId, req.ctx.user.id, JSON.stringify(b.ids)]);
  else await q('UPDATE notifications SET read_at=now() WHERE org_id=$1 AND user_id=$2 AND read_at IS NULL', [req.ctx.orgId, req.ctx.user.id]);
  res.json({ ok: true });
});

// ─── Templates ──────────────────────────────────────────────────────────────
r.get('/templates', async (req, res) => {
  res.json(await many('SELECT * FROM templates WHERE org_id IS NULL OR org_id=$1 ORDER BY org_id NULLS FIRST, name', [req.ctx.orgId]));
});
r.post('/templates', requirePerm('investigation.create'), async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(3).max(80), description: z.string().max(300).optional(), question: z.string().trim().min(8).max(1000), defaults: z.record(z.string(), z.any()).optional() }), req.body);
  const t = await one('INSERT INTO templates (org_id, name, description, question, defaults, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [req.ctx.orgId, b.name, b.description || null, b.question, JSON.stringify(b.defaults || {}), req.ctx.user.id]);
  await audit(req.ctx, 'template.created', { objectType: 'template', objectId: t.id, summary: `Template "${b.name}" created` });
  res.status(201).json(t);
});
r.delete('/templates/:id', requirePerm('investigation.create'), async (req, res) => {
  const t = await one('SELECT * FROM templates WHERE id=$1 AND org_id=$2', [req.params.id, req.ctx.orgId]);
  if (!t) throw notFound('Only your organisation’s templates can be deleted.');
  if (t.created_by !== req.ctx.user.id && !has(req.ctx, 'org.settings')) throw forbidden();
  await q('DELETE FROM templates WHERE id=$1', [t.id]);
  res.json({ ok: true });
});

// ─── Medicine overview ──────────────────────────────────────────────────────
r.get('/medicines/:name', async (req, res) => {
  const drug = await resolveDrug(req.params.name);
  const plan = { window: { from: '2004-01-01', to: new Date().toISOString().slice(0, 10) }, geography: 'all', population: [] };
  const clause = fda.drugClause(drug);
  const ctxc = fda.contextClauses(plan);
  const s = [clause, ...ctxc].join(' AND ');
  const out = { medicine: { mention: req.params.name, name: displayName(drug.name), ingredients: drug.ingredients, matchedBy: drug.matchedBy, resolved: drug.resolved }, sources: [] };
  try {
    const [tot, serious, death, reactions, years, countries] = await Promise.all([
      fda.total(s), fda.count(s, 'serious'), fda.count(s, 'seriousnessdeath'), fda.count(s, 'patient.reaction.reactionmeddrapt.exact', 20),
      fda.count(s, 'receivedate', 1000), fda.count(s, 'occurcountry.exact', 10),
    ]);
    const byYear = {};
    for (const x of years) { const y = String(x.time).slice(0, 4); byYear[y] = (byYear[y] || 0) + x.count; }
    out.reports = {
      total: tot.value, databaseUpdated: tot.lastUpdated, serious: serious.find((x) => String(x.term) === '1')?.count || 0, deaths: death.find((x) => String(x.term) === '1')?.count || 0,
      topReactions: breakdown(reactions, (t) => t.charAt(0) + t.slice(1).toLowerCase(), tot.value),
      byYear: Object.entries(byYear).map(([year, count]) => ({ year: Number(year), count })).sort((a, b) => a.year - b.year),
      countries: countries.map((c) => ({ code: c.term, count: c.count })),
    };
    out.sources.push({ source: 'FDA adverse event reports', status: 'searched' });
  } catch { out.sources.push({ source: 'FDA adverse event reports', status: 'unavailable' }); }
  try {
    const { results } = await fda.labels(drug, 1);
    const lab = results[0];
    if (lab) {
      const pick = (f) => (Array.isArray(lab[f]) ? lab[f].join(' ') : lab[f]) || null;
      out.label = { title: `${lab.openfda?.brand_name?.[0] || titleCase(drug.name)} — US prescribing information`, url: lab.set_id ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${lab.set_id}` : null,
        effective: lab.effective_time, boxedWarning: pick('boxed_warning')?.slice(0, 1500) || null, contraindications: pick('contraindications')?.slice(0, 1200) || null };
    } else out.label = null;
  } catch { out.label = undefined; }
  try {
    const syn = { acetaminophen: ['paracetamol'], rifampin: ['rifampicin'], 'valproic acid': ['valproate'] };
    const names = drug.ingredients.flatMap((i) => [i, ...(syn[i] || [])]).map((i) => `"${i}"[ti]`).join(' OR ');
    const res = await pubmed.searchIds(`(${names}) AND (adverse[ti] OR toxicity[ti] OR safety[ti] OR induced[ti] OR risk[ti] OR injury[ti] OR reactions[ti]) AND humans[mh] NOT "retracted publication"[pt]`, 6);
    const arts = await pubmed.fetchArticles(res.ids);
    out.literature = { hitCount: res.hitCount, source: 'PubMed', recent: arts.map((x) => ({ title: x.title, year: x.pubYear, url: pubmed.articleUrl(x), design: epmc.studyDesign(x).design })) };
  } catch { out.literature = null; }
  const ings = new Set(drug.ingredients.map((i) => i.toLowerCase()));
  out.regulatory = INDIA_REGULATORY.filter((a) => a.drugs.some((d) => ings.has(d))).map((a) => ({ id: a.id, title: a.title, date: a.date, authority: a.authority, action: a.action, text: a.text, url: a.url }));
  const p = [];
  const vis = visibleInvestigationsSql(req.ctx, p);
  p.push(`%${drug.ingredients[0].toLowerCase()}%`);
  out.investigations = await many(`SELECT i.id, i.ref, i.title, i.status FROM investigations i WHERE ${vis} AND lower((i.plan->'drugs')::text) LIKE $${p.length} ORDER BY i.updated_at DESC LIMIT 10`, p);
  res.json(out);
});

// ─── Platform administration (no tenant content) ───────────────────────────
const platform = Router();
platform.use(requirePlatformAdmin);
platform.get('/organisations', async (_req, res) => {
  res.json(await many(`SELECT o.id, o.name, o.slug, o.region, o.status, o.created_at,
      (SELECT count(*)::int FROM memberships m WHERE m.org_id=o.id AND m.status='active') AS members,
      (SELECT count(*)::int FROM investigations i WHERE i.org_id=o.id) AS investigations,
      (SELECT COALESCE(sum((usage->>'estimatedUsd')::float),0) FROM runs r WHERE r.org_id=o.id AND r.started_at > now() - interval '30 days') AS usd_30d
    FROM organisations o ORDER BY o.created_at DESC`));
});
platform.patch('/organisations/:id', async (req, res) => {
  const b = parse(z.object({ status: z.enum(['active', 'suspended']) }), req.body);
  const o = await one('UPDATE organisations SET status=$2 WHERE id=$1 RETURNING name', [req.params.id, b.status]);
  if (!o) throw notFound();
  if (b.status === 'suspended') await q('UPDATE sessions SET revoked_at=now() WHERE org_id=$1 AND revoked_at IS NULL', [req.params.id]);
  await audit(req.ctx, `platform.organisation_${b.status}`, { orgId: req.params.id, objectType: 'organisation', objectId: req.params.id, summary: `Organisation "${o.name}" ${b.status} by platform administrator` });
  res.json({ ok: true });
});

export { platform };
export default r;

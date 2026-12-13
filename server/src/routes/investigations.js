import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { q, one, many } from '../db/index.js';
import { parse, badRequest, notFound, forbidden, conflict, maskPersonalInfo } from '../lib/util.js';
import { requireOrg, requirePerm } from '../auth/session.js';
import { invAccess, visibleInvestigationsSql, has, INVESTIGATION_ROLES } from '../permissions/index.js';
import { audit, recentActivity, redactEntry } from '../services/audit.js';
import { notify, investigationPeople } from '../services/notifications.js';
import { buildPlan, revisePlan, describePlan } from '../pipeline/plan.js';
import { startRun, cancelRun, bus, STEPS } from '../pipeline/orchestrator.js';
import { softenWording } from '../pipeline/verification.js';
import { newUsage } from '../services/llm.js';
import { exportInvestigation, briefOptions } from '../reports/export.js';
import { runFollowUp } from '../agents/followUp.js';

const r = Router();
r.use(requireOrg);

export async function loadInvestigation(ctx, id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound('Investigation not found.');
  const inv = await one('SELECT * FROM investigations WHERE id=$1 AND org_id=$2', [id, ctx.orgId]);
  if (!inv) throw notFound('Investigation not found.');
  const m = await one('SELECT role FROM investigation_members WHERE investigation_id=$1 AND user_id=$2', [id, ctx.user.id]);
  const access = invAccess(ctx, inv, m?.role || null);
  if (!access.canView) throw notFound('Investigation not found.');
  return { inv, access };
}

async function nextRef(orgId) {
  const year = new Date().getFullYear();
  const row = await one(`SELECT count(*)::int AS n FROM investigations WHERE org_id=$1 AND ref LIKE $2`, [orgId, `INV-${year}-%`]);
  return `INV-${year}-${String(row.n + 1).padStart(4, '0')}`;
}

async function members(invId) {
  return many(`SELECT m.user_id AS id, m.role, u.name, u.email FROM investigation_members m JOIN users u ON u.id=m.user_id WHERE m.investigation_id=$1 ORDER BY m.added_at`, [invId]);
}

const Filters = z.object({
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  geography: z.string().max(3).optional(), population: z.array(z.string()).optional(),
  sources: z.record(z.string(), z.boolean()).optional(),
}).optional().default({});

// ─── List / dashboard ───────────────────────────────────────────────────────
r.get('/', async (req, res) => {
  const params = [];
  const where = [visibleInvestigationsSql(req.ctx, params)];
  const f = req.query;
  if (f.status) { params.push(String(f.status).split(',')); where.push(`i.status = ANY($${params.length}::text[])`); }
  else if (f.archived !== 'true') where.push(`i.status <> 'archived'`);
  if (f.priority) { params.push(String(f.priority).split(',')); where.push(`i.priority = ANY($${params.length}::text[])`); }
  if (f.owner === 'me') { params.push(req.ctx.user.id); where.push(`i.owner_id = $${params.length}`); }
  else if (f.owner) { params.push(f.owner); where.push(`i.owner_id = $${params.length}::uuid`); }
  if (f.mine === 'true') { params.push(req.ctx.user.id); where.push(`EXISTS (SELECT 1 FROM investigation_members mm WHERE mm.investigation_id=i.id AND mm.user_id=$${params.length})`); }
  if (f.attention === 'high') where.push(`i.attention->>'level' = 'high'`);
  if (f.watching === 'true') where.push('i.watch_enabled');
  if (f.q) { params.push(`%${String(f.q).toLowerCase()}%`); where.push(`(lower(i.title) LIKE $${params.length} OR lower(i.question) LIKE $${params.length} OR lower(i.ref) LIKE $${params.length} OR lower(i.plan::text) LIKE $${params.length})`); }
  if (f.from) { params.push(f.from); where.push(`i.updated_at >= $${params.length}::date`); }
  if (f.to) { params.push(f.to); where.push(`i.updated_at < ($${params.length}::date + 1)`); }
  const sort = { updated: 'i.updated_at DESC', created: 'i.created_at DESC', priority: `CASE i.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, i.updated_at DESC`, due: 'i.due_date ASC NULLS LAST' }[f.sort] || 'i.updated_at DESC';
  const rows = await many(`SELECT i.id, i.ref, i.title, i.question, i.status, i.run_state, i.priority, i.due_date, i.tags, i.attention, i.watch_enabled, i.watch_every_days, i.watch_last_at, i.created_at, i.updated_at,
      i.current_brief_version, i.plan->>'summary' AS scope, u.name AS owner_name, i.owner_id, t.name AS team_name,
      (SELECT content->'assessment'->>'label' FROM briefs b WHERE b.investigation_id=i.id ORDER BY version DESC LIMIT 1) AS assessment
    FROM investigations i JOIN users u ON u.id=i.owner_id LEFT JOIN teams t ON t.id=i.team_id
    WHERE ${where.join(' AND ')} ORDER BY ${sort} LIMIT 300`, params);
  res.json(rows);
});

r.get('/review-queue', async (req, res) => {
  const params = [];
  const where = [visibleInvestigationsSql(req.ctx, params), `i.status IN ('pending_review')`];
  if (!has(req.ctx, 'investigation.assign')) { params.push(req.ctx.user.id); where.push(`EXISTS (SELECT 1 FROM investigation_members mm WHERE mm.investigation_id=i.id AND mm.user_id=$${params.length} AND mm.role='reviewer')`); }
  res.json(await many(`SELECT i.id, i.ref, i.title, i.priority, i.due_date, i.attention, i.updated_at, u.name AS owner_name,
      (SELECT max(created_at) FROM review_actions ra WHERE ra.investigation_id=i.id AND ra.action='submitted') AS submitted_at
    FROM investigations i JOIN users u ON u.id=i.owner_id WHERE ${where.join(' AND ')} ORDER BY i.due_date ASC NULLS LAST, submitted_at ASC`, params));
});

r.get('/compare', async (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 3);
  if (ids.length < 2) throw badRequest('Choose two or three investigations to compare.');
  const out = [];
  for (const id of ids) {
    const { inv } = await loadInvestigation(req.ctx, id);
    const run = inv.current_run_id ? await one('SELECT analysis, coverage, finished_at FROM runs WHERE id=$1', [inv.current_run_id]) : null;
    const brief = await one('SELECT content FROM briefs WHERE investigation_id=$1 ORDER BY version DESC LIMIT 1', [inv.id]);
    const ev = inv.current_run_id ? await many(`SELECT stance, count(*)::int AS n FROM evidence_items WHERE run_id=$1 AND included GROUP BY stance`, [inv.current_run_id]) : [];
    out.push({ id: inv.id, ref: inv.ref, title: inv.title, scope: inv.plan?.summary, status: inv.status, metrics: run?.analysis?.metrics || [], assessment: brief?.content?.assessment || null,
      evidence: Object.fromEntries(ev.map((e) => [e.stance, e.n])), attention: inv.attention, finishedAt: run?.finished_at });
  }
  res.json(out);
});

// ─── Create & plan ──────────────────────────────────────────────────────────
export const CreateInvestigation = z.object({
  question: z.string().trim().min(8, 'Please describe the safety question in a sentence.').max(2000),
  title: z.string().trim().max(160).optional(), objective: z.string().max(1000).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'), dueDate: z.string().nullable().optional(),
  teamId: z.string().uuid().nullable().optional(), visibility: z.enum(['members', 'team', 'organisation']).default('members'),
  templateId: z.string().uuid().nullable().optional(), filters: Filters,
});

/** Create a draft investigation with a proposed plan. Used by the app and by agents (MCP / A2A). */
export async function createInvestigation(ctx, b) {
  const masked = maskPersonalInfo(b.question);
  if (b.teamId && !(await one('SELECT 1 FROM teams WHERE id=$1 AND org_id=$2', [b.teamId, ctx.orgId]))) throw badRequest('Unknown team.');
  const plan = await buildPlan(masked.text, b.filters, newUsage());
  const title = b.title || (plan.drugs.length ? `${plan.summary.split(',')[0]}` : masked.text.slice(0, 120));
  const ref = await nextRef(ctx.orgId);
  const inv = await one(`INSERT INTO investigations (org_id, ref, title, question, objective, owner_id, team_id, visibility, status, priority, due_date, plan, plan_version, template_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10,$11,1,$12) RETURNING *`,
  [ctx.orgId, ref, title.charAt(0).toUpperCase() + title.slice(1), masked.text, b.objective || plan.objective || null, ctx.user.id, b.teamId || null, b.visibility, b.priority, b.dueDate || null, JSON.stringify(plan), b.templateId || null]);
  await q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role, added_by) VALUES ($1,$2,$3,'owner',$2)`, [inv.id, ctx.user.id, ctx.orgId]);
  const via = ctx.agent ? ` (proposed by agent "${ctx.agent.name}")` : '';
  await audit(ctx, 'investigation.created', { objectType: 'investigation', objectId: inv.id, summary: `${ref} created: "${inv.title}"${via}`,
    details: { question: masked.text, personalInfoHidden: masked.found, ...(ctx.agent ? { agentToken: ctx.agent.tokenId, agentName: ctx.agent.name } : {}) } });
  if (ctx.agent) {
    await notify(ctx.orgId, [ctx.user.id], { kind: 'assignment', title: `${ref} proposed by ${ctx.agent.name}`,
      body: 'An agent opened this investigation for you. Check and confirm the plan before anything runs.', link: `/investigations/${inv.id}` });
  }
  return { id: inv.id, ref, plan, personalInfoHidden: masked.found };
}

r.post('/', requirePerm('investigation.create'), async (req, res) => {
  const b = parse(CreateInvestigation, req.body);
  res.status(201).json(await createInvestigation(req.ctx, b));
});

r.get('/:id', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  const [mem, latestRun, brief, team, owner] = await Promise.all([
    members(inv.id),
    one('SELECT id, run_number, status, trigger, steps, coverage, started_at, finished_at, diff FROM runs WHERE investigation_id=$1 ORDER BY run_number DESC LIMIT 1', [inv.id]),
    one('SELECT version, origin, created_at, verification, content->\'assessment\' AS assessment FROM briefs WHERE investigation_id=$1 ORDER BY version DESC LIMIT 1', [inv.id]),
    inv.team_id ? one('SELECT id, name FROM teams WHERE id=$1', [inv.team_id]) : null,
    one('SELECT id, name, email FROM users WHERE id=$1', [inv.owner_id]),
  ]);
  const lastReview = await one(`SELECT ra.action, ra.reason, ra.created_at, u.name AS actor FROM review_actions ra JOIN users u ON u.id=ra.actor_id
    WHERE ra.investigation_id=$1 AND ra.claim_id IS NULL ORDER BY ra.created_at DESC LIMIT 1`, [inv.id]);
  res.json({ ...inv, owner, team, members: mem, latestRun, brief, lastReview, access, steps: STEPS.map(([key, label]) => ({ key, label })) });
});

r.patch('/:id', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  const b = parse(z.object({
    title: z.string().trim().min(3).max(160).optional(), objective: z.string().max(1000).nullable().optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), dueDate: z.string().nullable().optional(),
    tags: z.array(z.string().max(40)).max(12).optional(), visibility: z.enum(['members', 'team', 'organisation']).optional(),
    teamId: z.string().uuid().nullable().optional(),
  }), req.body);
  if (!access.canEdit && !access.canAssign) throw forbidden();
  if ((b.priority || b.dueDate !== undefined) && !access.canAssign && !access.canEdit) throw forbidden();
  const sets = []; const params = [inv.id];
  const set = (col, v) => { params.push(v); sets.push(`${col}=$${params.length}`); };
  if (b.title) set('title', b.title);
  if (b.objective !== undefined) set('objective', b.objective);
  if (b.priority) set('priority', b.priority);
  if (b.dueDate !== undefined) set('due_date', b.dueDate || null);
  if (b.tags) set('tags', JSON.stringify(b.tags));
  if (b.visibility) set('visibility', b.visibility);
  if (b.teamId !== undefined) set('team_id', b.teamId);
  if (!sets.length) return res.json({ ok: true });
  await q(`UPDATE investigations SET ${sets.join(', ')}, updated_at=now() WHERE id=$1`, params);
  await audit(req.ctx, 'investigation.details_changed', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} details changed`,
    details: { before: { title: inv.title, priority: inv.priority, due: inv.due_date, visibility: inv.visibility }, changes: b } });
  res.json({ ok: true });
});

r.post('/:id/plan', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canEdit) throw forbidden();
  if (inv.run_state === 'running') throw conflict('Wait for the current run to finish before changing the plan.');
  if (['pending_review', 'reviewed'].includes(inv.status)) throw conflict('Reopen the investigation before changing the plan.');
  const b = parse(z.object({
    question: z.string().trim().min(8).max(2000).optional(),
    drugs: z.array(z.string().trim().min(2)).max(3).optional(), comparators: z.array(z.string().trim().min(2)).max(2).optional(),
    events: z.array(z.union([z.string().trim().min(2), z.object({ phrase: z.string(), terms: z.array(z.string()).optional() })])).max(5).optional(),
    population: z.array(z.string()).optional(), geography: z.string().max(3).optional(),
    window: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).partial().optional(),
    sources: z.record(z.string(), z.boolean()).optional(),
  }), req.body);
  let plan;
  if (b.question && b.question !== inv.question) {
    const masked = maskPersonalInfo(b.question).text;
    plan = await buildPlan(masked, { geography: inv.plan?.geography, population: inv.plan?.population }, newUsage());
    await q('UPDATE investigations SET question=$2 WHERE id=$1', [inv.id, masked]);
  } else {
    plan = await revisePlan(inv.plan, b);
  }
  await q('UPDATE investigations SET plan=$2, plan_version=plan_version+1, plan_confirmed_at=NULL, updated_at=now() WHERE id=$1', [inv.id, JSON.stringify(plan)]);
  await audit(req.ctx, 'investigation.plan_changed', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} plan changed: ${plan.summary}`, details: { before: inv.plan?.summary, after: plan.summary } });
  res.json({ plan, planVersion: inv.plan_version + 1 });
});

r.post('/:id/plan/confirm', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canRun) throw forbidden();
  const blocking = (inv.plan?.clarifications || []).filter((c) => c.field === 'drugs' && !inv.plan.drugs.length);
  if (blocking.length) throw badRequest(blocking[0].message);
  await q('UPDATE investigations SET plan_confirmed_at=now() WHERE id=$1', [inv.id]);
  await audit(req.ctx, 'investigation.plan_confirmed', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} plan ${inv.plan_version} confirmed: ${inv.plan.summary}` });
  const fresh = await one('SELECT * FROM investigations WHERE id=$1', [inv.id]);
  const run = await startRun(req.ctx, fresh);
  res.json({ runId: run.id });
});

// ─── Runs ───────────────────────────────────────────────────────────────────
r.post('/:id/run', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canRun) throw forbidden();
  if (!inv.plan_confirmed_at) throw badRequest('Confirm the plan first.');
  const run = await startRun(req.ctx, inv);
  res.json({ runId: run.id });
});

r.post('/:id/runs/:runId/cancel', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canRun) throw forbidden();
  await cancelRun(req.params.runId);
  await audit(req.ctx, 'investigation.run_stop_requested', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: stop requested` });
  res.json({ ok: true });
});

r.get('/:id/runs', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  res.json(await many(`SELECT r.id, r.run_number, r.trigger, r.status, r.plan_version, r.plan->>'summary' AS scope, r.started_at, r.finished_at, r.diff, r.coverage, r.fingerprint, r.steps, r.agents, u.name AS started_by
    FROM runs r LEFT JOIN users u ON u.id=r.started_by WHERE r.investigation_id=$1 ORDER BY r.run_number DESC`, [inv.id]));
});

r.get('/:id/runs/:runId', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  const run = await one('SELECT id, run_number, trigger, status, plan, plan_version, steps, coverage, cohort, analysis, diff, started_at, finished_at FROM runs WHERE id=$1 AND investigation_id=$2', [req.params.runId, inv.id]);
  if (!run) throw notFound();
  res.json(run);
});

r.get('/:id/runs/:runId/stream', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  const run = await one('SELECT id, status, steps FROM runs WHERE id=$1 AND investigation_id=$2', [req.params.runId, inv.id]);
  if (!run) throw notFound();
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  send({ type: 'snapshot', steps: run.steps, status: run.status });
  if (run.status !== 'running') { send({ type: 'done', status: run.status }); return res.end(); }
  const listener = (ev) => { send(ev); if (ev.type === 'done') res.end(); };
  bus.on(`run:${run.id}`, listener);
  const ping = setInterval(() => res.write(': keep-alive\n\n'), 20000);
  req.on('close', () => { clearInterval(ping); bus.off(`run:${run.id}`, listener); });
});

// ─── Evidence & brief ───────────────────────────────────────────────────────
r.get('/:id/evidence', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  const runId = req.query.run || inv.current_run_id;
  if (!runId) return res.json({ items: [], excluded: [] });
  const rows = await many(`SELECT * FROM evidence_items WHERE run_id=$1 AND investigation_id=$2 ORDER BY included DESC, length(ref), ref`, [runId, inv.id]);
  res.json({ runId, items: rows.filter((r) => r.included), excluded: rows.filter((r) => !r.included) });
});

r.get('/:id/cases', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  const runId = req.query.run || inv.current_run_id;
  if (!runId) return res.json(null);
  const run = await one('SELECT cohort, analysis, coverage, plan FROM runs WHERE id=$1 AND investigation_id=$2', [runId, inv.id]);
  res.json(run);
});

r.get('/:id/briefs', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  res.json(await many(`SELECT b.version, b.origin, b.change_note, b.created_at, b.verification, u.name AS created_by FROM briefs b LEFT JOIN users u ON u.id=b.created_by
    WHERE b.investigation_id=$1 ORDER BY b.version DESC`, [inv.id]));
});

r.get('/:id/brief', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  const v = Number(req.query.version) || null;
  const b = v ? await one('SELECT * FROM briefs WHERE investigation_id=$1 AND version=$2', [inv.id, v])
    : await one('SELECT * FROM briefs WHERE investigation_id=$1 ORDER BY version DESC LIMIT 1', [inv.id]);
  if (!b) return res.json(null);
  const reviewActions = await many(`SELECT ra.action, ra.claim_id, ra.reason, ra.brief_version, ra.created_at, u.name AS actor FROM review_actions ra JOIN users u ON u.id=ra.actor_id
    WHERE ra.investigation_id=$1 ORDER BY ra.created_at`, [inv.id]);
  res.json({ ...b, reviewActions });
});

/**
 * Edit the brief. Every edit creates a new version; system-drafted and
 * person-written text stay distinguishable.
 * ops: [{ op:'edit', claimId, text } | { op:'remove', claimId, reason } | { op:'add', section, text, refs }
 *       | { op:'endorse', claimId } | { op:'mark_unverified', claimId, reason } | { op:'assessment', strength, rationale }]
 */
r.patch('/:id/brief', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canEdit && !access.canReview) throw forbidden();
  if (['reviewed', 'archived'].includes(inv.status)) throw conflict('Reopen the investigation to change a reviewed brief.');
  const b = parse(z.object({ note: z.string().max(500).optional(), ops: z.array(z.object({
    op: z.enum(['edit', 'remove', 'add', 'endorse', 'mark_unverified', 'assessment', 'restore']), claimId: z.string().optional(), section: z.string().optional(),
    text: z.string().max(2000).optional(), refs: z.array(z.string()).optional(), reason: z.string().max(500).optional(),
    strength: z.enum(['strong', 'moderate', 'limited', 'insufficient']).optional(), rationale: z.string().max(1500).optional(),
  })).min(1).max(50) }), req.body);
  const cur = await one('SELECT * FROM briefs WHERE investigation_id=$1 ORDER BY version DESC LIMIT 1', [inv.id]);
  if (!cur) throw badRequest('There is no brief yet.');
  const content = structuredClone(cur.content);
  const find = (id) => { for (const s of content.sections) { const i = s.claims.findIndex((c) => c.id === id); if (i >= 0) return { s, i, c: s.claims[i] }; } return null; };
  const validRefs = new Set((await many('SELECT ref FROM evidence_items WHERE run_id=$1 AND included', [cur.run_id])).map((x) => x.ref));
  const run = cur.run_id ? await one('SELECT analysis FROM runs WHERE id=$1', [cur.run_id]) : null;
  for (const m of run?.analysis?.metrics || []) validRefs.add(m.id);
  let maxId = Math.max(0, ...content.sections.flatMap((s) => s.claims.map((c) => Number(String(c.id).slice(1)) || 0)), ...(content.removed || []).map((c) => Number(String(c.id).slice(1)) || 0));
  const who = { id: req.ctx.user.id, name: req.ctx.user.name, at: new Date().toISOString() };
  const summary = [];
  for (const op of b.ops) {
    if (op.op === 'assessment') {
      if (!access.canReview && !access.canEdit) throw forbidden();
      content.assessment = { ...content.assessment, strength: op.strength || content.assessment.strength, rationale: op.rationale || content.assessment.rationale, changedBy: who };
      summary.push('assessment changed');
      continue;
    }
    if (op.op === 'add') {
      const sec = content.sections.find((s) => s.key === op.section);
      if (!sec || !op.text) throw badRequest('Choose a section and enter text.');
      const refs = (op.refs || []).map((x) => x.toUpperCase()).filter((x) => validRefs.has(x));
      sec.claims.push({ id: `C${++maxId}`, text: softenWording(maskPersonalInfo(op.text).text).text, refs, origin: 'reviewer', status: 'endorsed', author: who });
      summary.push(`statement added to ${sec.title}`);
      continue;
    }
    if (op.op === 'restore') {
      const idx = (content.removed || []).findIndex((x) => x.id === op.claimId);
      if (idx < 0) throw notFound('Statement not found.');
      const [rm] = content.removed.splice(idx, 1);
      const sec = content.sections.find((s) => s.title === rm.section) || content.sections[0];
      sec.claims.push({ id: rm.id, text: rm.text, refs: [], origin: 'reviewer', status: 'endorsed', author: who, restored: true, note: op.reason || 'Restored by reviewer' });
      summary.push(`removed statement ${rm.id} restored`);
      continue;
    }
    const hit = find(op.claimId);
    if (!hit) throw notFound(`Statement ${op.claimId} not found.`);
    if (op.op === 'edit') {
      if (!op.text) throw badRequest('Enter the new wording.');
      hit.c.previous = [...(hit.c.previous || []), { text: hit.c.text, origin: hit.c.origin }];
      hit.c.text = softenWording(maskPersonalInfo(op.text).text).text;
      if (op.refs) hit.c.refs = op.refs.map((x) => x.toUpperCase()).filter((x) => validRefs.has(x));
      hit.c.origin = 'reviewer'; hit.c.status = 'endorsed'; hit.c.author = who;
      summary.push(`${op.claimId} edited`);
    } else if (op.op === 'remove') {
      hit.s.claims.splice(hit.i, 1);
      content.removed = [...(content.removed || []), { id: hit.c.id, section: hit.s.title, text: hit.c.text, reason: op.reason || 'Removed by reviewer', removedBy: who }];
      summary.push(`${op.claimId} removed`);
    } else if (op.op === 'endorse') {
      hit.c.status = 'endorsed'; hit.c.endorsedBy = who;
      summary.push(`${op.claimId} confirmed`);
    } else if (op.op === 'mark_unverified') {
      hit.c.status = 'partly'; hit.c.notes = [...(hit.c.notes || []), op.reason || 'Marked as not verified by reviewer'];
      summary.push(`${op.claimId} marked not verified`);
    }
    if (['endorse', 'mark_unverified'].includes(op.op)) {
      await q('INSERT INTO review_actions (org_id, investigation_id, brief_version, action, claim_id, reason, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [inv.org_id, inv.id, cur.version + 1, op.op === 'endorse' ? 'claim_confirmed' : 'claim_marked_unverified', op.claimId, op.reason || null, req.ctx.user.id]);
    }
  }
  const factual = content.sections.flatMap((s) => s.claims).filter((c) => c.status !== 'guidance');
  content.verification = { ...(content.verification || {}), statements: factual.length, supported: factual.filter((c) => ['supported', 'endorsed'].includes(c.status)).length,
    partly: factual.filter((c) => c.status === 'partly').length, removed: (content.removed || []).length };
  const version = cur.version + 1;
  await q(`INSERT INTO briefs (org_id, investigation_id, run_id, version, origin, content, verification, change_note, created_by) VALUES ($1,$2,$3,$4,'reviewer',$5,$6,$7,$8)`,
    [inv.org_id, inv.id, cur.run_id, version, JSON.stringify(content), JSON.stringify(content.verification), b.note || summary.join('; '), req.ctx.user.id]);
  await q('UPDATE investigations SET current_brief_version=$2, updated_at=now() WHERE id=$1', [inv.id, version]);
  await audit(req.ctx, 'brief.edited', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} brief version ${version}: ${summary.join('; ')}`, details: { fromVersion: cur.version, ops: b.ops } });
  res.json({ version });
});

// ─── Members ────────────────────────────────────────────────────────────────
r.post('/:id/members', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  const b = parse(z.object({ userId: z.string().uuid(), role: z.enum(INVESTIGATION_ROLES.filter((x) => x !== 'owner')) }), req.body);
  const isOwner = access.invRole === 'owner';
  if (!access.canAssign && !(isOwner && ['collaborator', 'viewer', 'investigator'].includes(b.role))) throw forbidden('Only safety leads can assign reviewers.');
  const u = await one(`SELECT u.id, u.name, u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.user_id=$2 AND m.status='active'`, [req.ctx.orgId, b.userId]);
  if (!u) throw badRequest('That person is not an active member of this organisation.');
  if (u.id === inv.owner_id) throw badRequest('The owner already has full access.');
  await q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role, added_by) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (investigation_id, user_id) DO UPDATE SET role=$4`, [inv.id, u.id, req.ctx.orgId, b.role, req.ctx.user.id]);
  await notify(req.ctx.orgId, [u.id], { kind: 'assignment', title: `You were added to ${inv.ref} as ${b.role}`, body: inv.title, link: `/investigations/${inv.id}` }, req.ctx.user.id);
  await audit(req.ctx, 'investigation.member_added', { objectType: 'investigation', objectId: inv.id, summary: `${u.email} added to ${inv.ref} as ${b.role}` });
  res.json({ ok: true });
});

r.delete('/:id/members/:userId', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canAssign && access.invRole !== 'owner') throw forbidden();
  if (req.params.userId === inv.owner_id) throw badRequest('Transfer ownership before removing the owner.');
  await q('DELETE FROM investigation_members WHERE investigation_id=$1 AND user_id=$2', [inv.id, req.params.userId]);
  await audit(req.ctx, 'investigation.member_removed', { objectType: 'investigation', objectId: inv.id, summary: `Member removed from ${inv.ref}` });
  res.json({ ok: true });
});

r.post('/:id/transfer', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canAssign && access.invRole !== 'owner') throw forbidden();
  const b = parse(z.object({ userId: z.string().uuid() }), req.body);
  const u = await one(`SELECT u.id, u.email FROM memberships m JOIN users u ON u.id=m.user_id JOIN roles r ON r.id=m.role_id WHERE m.org_id=$1 AND m.user_id=$2 AND m.status='active' AND r.permissions ? 'investigation.edit'`, [req.ctx.orgId, b.userId]);
  if (!u) throw badRequest('The new owner must be an active member who can edit investigations.');
  await q(`UPDATE investigation_members SET role='investigator' WHERE investigation_id=$1 AND user_id=$2`, [inv.id, inv.owner_id]);
  await q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role, added_by) VALUES ($1,$2,$3,'owner',$4) ON CONFLICT (investigation_id, user_id) DO UPDATE SET role='owner'`, [inv.id, u.id, req.ctx.orgId, req.ctx.user.id]);
  await q('UPDATE investigations SET owner_id=$2, updated_at=now() WHERE id=$1', [inv.id, u.id]);
  await notify(req.ctx.orgId, [u.id], { kind: 'assignment', title: `You now own ${inv.ref}`, body: inv.title, link: `/investigations/${inv.id}` }, req.ctx.user.id);
  await audit(req.ctx, 'investigation.ownership_transferred', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} ownership transferred to ${u.email}` });
  res.json({ ok: true });
});

// ─── Review workflow ────────────────────────────────────────────────────────
async function reviewAction(ctx, inv, action, reason, version) {
  await q('INSERT INTO review_actions (org_id, investigation_id, brief_version, action, reason, actor_id) VALUES ($1,$2,$3,$4,$5,$6)', [inv.org_id, inv.id, version, action, reason || null, ctx.user.id]);
}

r.post('/:id/submit', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canEdit) throw forbidden();
  if (!['in_progress', 'changes_requested'].includes(inv.status) || !inv.current_brief_version) throw conflict('Run the investigation and prepare a brief before submitting it for review.');
  if (inv.run_state === 'running') throw conflict('Wait for the current run to finish.');
  const b = parse(z.object({ note: z.string().max(1000).optional(), reviewerId: z.string().uuid().optional() }), req.body);
  if (b.reviewerId) {
    const u = await one(`SELECT u.id FROM memberships m JOIN users u ON u.id=m.user_id JOIN roles r ON r.id=m.role_id WHERE m.org_id=$1 AND m.user_id=$2 AND m.status='active' AND r.permissions ? 'review.perform'`, [inv.org_id, b.reviewerId]);
    if (!u) throw badRequest('Choose a reviewer whose role allows reviewing.');
    if (b.reviewerId === inv.owner_id) throw badRequest('The owner cannot review their own investigation.');
    await q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role, added_by) VALUES ($1,$2,$3,'reviewer',$4) ON CONFLICT (investigation_id, user_id) DO UPDATE SET role='reviewer'`, [inv.id, b.reviewerId, inv.org_id, req.ctx.user.id]);
  }
  const reviewers = await investigationPeople(inv.id, ['reviewer']);
  if (!reviewers.length) throw badRequest('Assign a reviewer before submitting.');
  await q(`UPDATE investigations SET status='pending_review', updated_at=now() WHERE id=$1`, [inv.id]);
  await reviewAction(req.ctx, inv, 'submitted', b.note, inv.current_brief_version);
  await notify(inv.org_id, reviewers, { kind: 'review', title: `Review requested: ${inv.ref}`, body: b.note || inv.title, link: `/investigations/${inv.id}?tab=review` }, req.ctx.user.id);
  await audit(req.ctx, 'investigation.submitted_for_review', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} brief v${inv.current_brief_version} submitted for review` });
  res.json({ ok: true });
});

r.post('/:id/review', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  const b = parse(z.object({ decision: z.enum(['approve', 'request_changes', 'return_for_investigation', 'reject']), reason: z.string().trim().max(2000).optional() }), req.body);
  if (!access.canReview) throw forbidden('You are not a reviewer on this investigation.');
  if (inv.status !== 'pending_review') throw conflict('This investigation is not waiting for review.');
  if (b.decision !== 'approve' && !b.reason) throw badRequest('Please give a reason so the investigator knows what to change.');
  if (b.decision === 'approve') {
    if (!access.canApprove) throw forbidden(inv.owner_id === req.ctx.user.id ? 'You cannot approve an investigation you own.' : 'Your role does not allow approval.');
    const brief = await one('SELECT content FROM briefs WHERE investigation_id=$1 AND version=$2', [inv.id, inv.current_brief_version]);
    const open = brief.content.sections.flatMap((s) => s.claims).filter((c) => c.status === 'partly');
    if (open.length) throw conflict(`${open.length} statement(s) still need confirmation. Confirm, edit or remove them before approving.`);
  }
  const status = { approve: 'reviewed', request_changes: 'changes_requested', return_for_investigation: 'changes_requested', reject: 'changes_requested' }[b.decision];
  await q(`UPDATE investigations SET status=$2, updated_at=now() WHERE id=$1`, [inv.id, status]);
  await reviewAction(req.ctx, inv, b.decision === 'approve' ? 'approved' : b.decision === 'reject' ? 'rejected' : b.decision === 'request_changes' ? 'changes_requested' : 'returned', b.reason, inv.current_brief_version);
  const people = await investigationPeople(inv.id, ['owner', 'investigator']);
  const labels = { approve: 'approved', request_changes: 'needs changes', return_for_investigation: 'returned for more investigation', reject: 'rejected' };
  await notify(inv.org_id, people, { kind: 'review', title: `${inv.ref} ${labels[b.decision]}`, body: b.reason || `Signed off by ${req.ctx.user.name}`, link: `/investigations/${inv.id}?tab=review` }, req.ctx.user.id);
  await audit(req.ctx, `review.${b.decision}`, { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} brief v${inv.current_brief_version} ${labels[b.decision]} by ${req.ctx.user.name}`, details: { reason: b.reason || null } });
  res.json({ ok: true, status });
});

r.post('/:id/reopen', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  const b = parse(z.object({ reason: z.string().trim().min(3, 'Please give a reason for reopening.').max(1000) }), req.body);
  const allowed = inv.status === 'archived' ? access.canArchive || has(req.ctx, 'investigation.archive') : (access.canEdit || access.canAssign || access.canReview);
  if (!allowed) throw forbidden();
  if (!['reviewed', 'archived', 'pending_review'].includes(inv.status)) throw conflict('Only submitted, reviewed or archived investigations can be reopened.');
  await q(`UPDATE investigations SET status='in_progress', archived_at=NULL, updated_at=now() WHERE id=$1`, [inv.id]);
  await reviewAction(req.ctx, inv, 'reopened', b.reason, inv.current_brief_version);
  await audit(req.ctx, 'investigation.reopened', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} reopened: ${b.reason}` });
  res.json({ ok: true });
});

r.post('/:id/archive', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canArchive) throw forbidden();
  if (inv.run_state === 'running') throw conflict('Wait for the current run to finish.');
  await q(`UPDATE investigations SET status='archived', archived_at=now(), watch_enabled=false, updated_at=now() WHERE id=$1`, [inv.id]);
  await audit(req.ctx, 'investigation.archived', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} archived` });
  res.json({ ok: true });
});

r.post('/:id/duplicate', requirePerm('investigation.create'), async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  const ref = await nextRef(req.ctx.orgId);
  const copy = await one(`INSERT INTO investigations (org_id, ref, title, question, objective, owner_id, team_id, visibility, status, priority, plan, plan_version)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10,1) RETURNING id`, [req.ctx.orgId, ref, `${inv.title} (copy)`, inv.question, inv.objective, req.ctx.user.id, inv.team_id, inv.visibility, inv.priority, JSON.stringify(inv.plan)]);
  await q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role, added_by) VALUES ($1,$2,$3,'owner',$2)`, [copy.id, req.ctx.user.id, req.ctx.orgId]);
  await audit(req.ctx, 'investigation.duplicated', { objectType: 'investigation', objectId: copy.id, summary: `${ref} created as a copy of ${inv.ref}` });
  res.status(201).json({ id: copy.id, ref });
});

r.post('/:id/watch', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canWatch) throw forbidden();
  const b = parse(z.object({ enabled: z.boolean(), everyDays: z.number().int().min(1).max(90).optional() }), req.body);
  if (b.enabled && !inv.plan_confirmed_at) throw badRequest('Run the investigation once before turning on automatic checks.');
  await q('UPDATE investigations SET watch_enabled=$2, watch_every_days=COALESCE($3, watch_every_days), updated_at=now() WHERE id=$1', [inv.id, b.enabled, b.everyDays || null]);
  await audit(req.ctx, b.enabled ? 'investigation.watch_on' : 'investigation.watch_off', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: automatic re-check ${b.enabled ? `every ${b.everyDays || inv.watch_every_days} days` : 'turned off'}` });
  res.json({ ok: true });
});

r.post('/:id/check-now', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canWatch && !access.canEdit) throw forbidden();
  const run = await startRun(req.ctx, inv, { trigger: 'watch' });
  res.json({ runId: run.id });
});

// ─── Comments ───────────────────────────────────────────────────────────────
r.get('/:id/comments', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  res.json(await many(`SELECT c.*, u.name AS author_name FROM comments c JOIN users u ON u.id=c.author_id WHERE c.investigation_id=$1 ORDER BY c.created_at`, [inv.id]));
});

r.post('/:id/comments', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canComment) throw forbidden();
  const b = parse(z.object({ body: z.string().trim().min(1).max(4000), parentId: z.string().uuid().nullable().optional(),
    anchor: z.object({ type: z.enum(['claim', 'evidence', 'figure']), id: z.string().max(20) }).nullable().optional(), mentions: z.array(z.string().uuid()).max(10).optional() }), req.body);
  const body = maskPersonalInfo(b.body).text;
  const c = await one(`INSERT INTO comments (org_id, investigation_id, author_id, parent_id, anchor, body, mentions) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [inv.org_id, inv.id, req.ctx.user.id, b.parentId || null, b.anchor ? JSON.stringify(b.anchor) : null, body, JSON.stringify(b.mentions || [])]);
  const mentioned = b.mentions?.length ? (await many(`SELECT user_id FROM memberships WHERE org_id=$1 AND status='active' AND $2::jsonb ? user_id::text`, [inv.org_id, JSON.stringify(b.mentions)])).map((x) => x.user_id) : [];
  await notify(inv.org_id, mentioned, { kind: 'mention', title: `${req.ctx.user.name} mentioned you on ${inv.ref}`, body: body.slice(0, 160), link: `/investigations/${inv.id}?tab=review` }, req.ctx.user.id);
  const others = (await investigationPeople(inv.id)).filter((u) => !mentioned.includes(u));
  await notify(inv.org_id, others, { kind: 'comment', title: `New comment on ${inv.ref}`, body: body.slice(0, 160), link: `/investigations/${inv.id}?tab=review` }, req.ctx.user.id);
  await audit(req.ctx, 'comment.added', { objectType: 'investigation', objectId: inv.id, summary: `Comment on ${inv.ref}${b.anchor ? ` (${b.anchor.id})` : ''}` });
  res.status(201).json(c);
});

r.patch('/:id/comments/:cid', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canComment) throw forbidden();
  const b = parse(z.object({ resolved: z.boolean() }), req.body);
  await q('UPDATE comments SET resolved_at = CASE WHEN $3 THEN now() ELSE NULL END WHERE id=$1 AND investigation_id=$2', [req.params.cid, inv.id, b.resolved]);
  res.json({ ok: true });
});

// ─── Activity & export ──────────────────────────────────────────────────────
// ─── Follow-up questions (answered by the follow-up agent) ───────────────────
r.get('/:id/followups', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  res.json(await many(`SELECT f.id, f.question, f.status, f.steps, f.answer, f.sources, f.method, f.created_at, f.finished_at, u.name AS asked_by_name
    FROM followups f JOIN users u ON u.id=f.asked_by WHERE f.investigation_id=$1 AND f.org_id=$2 ORDER BY f.created_at DESC LIMIT 20`, [inv.id, req.ctx.orgId]));
});

r.post('/:id/followups', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!(access.canRun || access.canEdit || access.canReview)) throw forbidden('Your role cannot ask follow-up questions on this investigation.');
  const b = parse(z.object({ question: z.string().trim().min(5, 'Write the question in a few words.').max(400) }), req.body);
  if (!inv.current_run_id) throw badRequest('Run the investigation first, so there is evidence to build on.');
  const busy = await one(`SELECT id FROM followups WHERE investigation_id=$1 AND status='running' AND created_at > now() - interval '10 minutes'`, [inv.id]);
  if (busy) throw conflict('A follow-up question is already being answered for this investigation. Please wait for it to finish.');
  const run = await one('SELECT id, plan, analysis FROM runs WHERE id=$1', [inv.current_run_id]);
  const evidence = await many(`SELECT ref, title, url, stance, passage, metadata FROM evidence_items WHERE run_id=$1 AND included ORDER BY ref`, [inv.current_run_id]);
  const followUp = await one(`INSERT INTO followups (org_id, investigation_id, run_id, question, asked_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, question, status, created_at`,
    [req.ctx.orgId, inv.id, inv.current_run_id, b.question, req.ctx.user.id]);
  await audit(req.ctx, 'investigation.followup_asked', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: follow-up question asked`, details: { followUpId: followUp.id, question: b.question } });
  runFollowUp({ followUp, inv, run, evidence }).catch(async (e) => {
    console.error('[follow-up] unexpected', e);
    await q(`UPDATE followups SET status='failed', finished_at=now() WHERE id=$1`, [followUp.id]);
  });
  res.status(202).json(followUp);
});

// ─── Attachments: files kept with an investigation ───────────────────────────
// Organisation- and investigation-scoped; types are checked by extension and always downloaded, never rendered.
const ATTACH_TYPES = {
  pdf: 'application/pdf', csv: 'text/csv', txt: 'text/plain', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
};
const attachUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const safeName = (n) => String(n || 'file').replace(/[^\w.\- ()]+/g, '_').slice(0, 120);

r.get('/:id/attachments', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  res.json(await many(`SELECT a.id, a.file_name, a.size_bytes, a.note, a.created_at, a.uploaded_by, u.name AS uploaded_by_name
    FROM attachments a JOIN users u ON u.id=a.uploaded_by WHERE a.investigation_id=$1 AND a.org_id=$2 ORDER BY a.created_at DESC`, [inv.id, req.ctx.orgId]));
});

r.post('/:id/attachments', (req, res, next) => attachUpload.single('file')(req, res, (e) => {
  if (e) return next(badRequest(e.code === 'LIMIT_FILE_SIZE' ? 'Files can be up to 10 MB.' : 'The file could not be read.'));
  next();
}), async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canComment) throw forbidden('You cannot add files to this investigation.');
  if (!req.file) throw badRequest('Choose a file to attach.');
  const ext = (req.file.originalname.split('.').pop() || '').toLowerCase();
  if (!ATTACH_TYPES[ext]) throw badRequest('Attach a PDF, Word, Excel, CSV, text or image file.');
  const note = String(req.body?.note || '').trim().slice(0, 300) || null;
  const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const row = await one(`INSERT INTO attachments (org_id, investigation_id, file_name, mime, size_bytes, content, content_hash, note, uploaded_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, file_name, size_bytes, created_at`,
  [req.ctx.orgId, inv.id, safeName(req.file.originalname), ATTACH_TYPES[ext], req.file.size, req.file.buffer, hash, note, req.ctx.user.id]);
  await audit(req.ctx, 'attachment.added', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: file "${row.file_name}" attached`, details: { attachmentId: row.id, sha256: hash, bytes: req.file.size } });
  res.status(201).json(row);
});

r.get('/:id/attachments/:aid', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  if (!/^[0-9a-f-]{36}$/i.test(req.params.aid)) throw notFound('File not found.');
  const a = await one('SELECT file_name, mime, content FROM attachments WHERE id=$1 AND investigation_id=$2 AND org_id=$3', [req.params.aid, inv.id, req.ctx.orgId]);
  if (!a) throw notFound('File not found.');
  await audit(req.ctx, 'attachment.downloaded', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: file "${a.file_name}" downloaded` });
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${a.file_name.replace(/"/g, '')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(a.content));
});

r.delete('/:id/attachments/:aid', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!/^[0-9a-f-]{36}$/i.test(req.params.aid)) throw notFound('File not found.');
  const a = await one('SELECT id, file_name, uploaded_by FROM attachments WHERE id=$1 AND investigation_id=$2 AND org_id=$3', [req.params.aid, inv.id, req.ctx.orgId]);
  if (!a) throw notFound('File not found.');
  if (a.uploaded_by !== req.ctx.user.id && !access.canEdit) throw forbidden('Only the person who added this file, or someone who can edit the investigation, can remove it.');
  await q('DELETE FROM attachments WHERE id=$1', [a.id]);
  await audit(req.ctx, 'attachment.removed', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: file "${a.file_name}" removed` });
  res.json({ ok: true });
});

r.get('/:id/activity', async (req, res) => {
  const { inv } = await loadInvestigation(req.ctx, req.params.id);
  const rows = await recentActivity(req.ctx.orgId, { objectType: 'investigation', objectId: inv.id, limit: 200, withActor: true });
  res.json(rows.map((row) => redactEntry(req.ctx, row))); // addresses and internal details only for audit.view or their own entries
});

r.get('/:id/export', async (req, res) => {
  const { inv, access } = await loadInvestigation(req.ctx, req.params.id);
  if (!access.canExport) throw forbidden('Your role does not allow downloading reports.');
  const org = await one('SELECT settings FROM organisations WHERE id=$1', [inv.org_id]);
  const policy = org.settings?.exportPolicy || 'permitted';
  if (policy === 'disabled') throw forbidden('Downloads are turned off for this organisation.');
  if (policy === 'approved_only' && inv.status !== 'reviewed') throw forbidden('Your organisation only allows downloading approved investigations.');
  const format = ['pdf', 'docx', 'json'].includes(req.query.format) ? req.query.format : 'pdf';
  const version = Number(req.query.version) || inv.current_brief_version;
  // PDF and Word can leave out optional parts; the complete record is always complete.
  const opts = format === 'json' ? briefOptions() : briefOptions(req.query.sections, req.query.evidence);
  const file = await exportInvestigation(req.ctx, inv, version, format, opts);
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
  res.send(file.buffer);
});

export default r;
export { describePlan };

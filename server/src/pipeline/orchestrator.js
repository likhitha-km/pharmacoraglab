import { EventEmitter } from 'node:events';
import { q, one, many } from '../db/index.js';
import { gatherCases } from './cases.js';
import { gatherEvidence, regulatoryActionsFor, highlights, searchTerms } from './evidence.js';
import { TEAM } from '../agents/team.js';
import { counterEvidenceAgent } from '../agents/counterEvidence.js';
import { fullTextReaderAgent } from '../agents/fullTextReader.js';
import { reproduceFigures } from '../agents/reproducibility.js';
import { analyse } from './analytics.js';
import { weighEvidence, writeBrief } from './synthesis.js';
import { verifyBrief, ensureBalance, attention } from './verification.js';
import { newUsage } from '../services/llm.js';
import { audit } from '../services/audit.js';
import { notify, investigationPeople } from '../services/notifications.js';
import { hashObject, conflict, badRequest } from '../lib/util.js';
import { config } from '../config.js';

export const STEPS = [
  ['cases', 'Gathering reported cases'],
  ['evidence', 'Searching literature, product labels and regulatory notices'],
  ['counter', 'Looking for evidence against the association'],
  ['reading', 'Reading the full text of open-access studies'],
  ['analysis', 'Analysing reporting patterns'],
  ['reproduce', 'Re-calculating the figures independently'],
  ['weighing', 'Weighing supporting and contradicting evidence'],
  ['writing', 'Writing the investigation brief'],
  ['checking', 'Checking every statement against its source'],
  ['review', 'Final wording and priority review'],
];
const CHECK_STEPS = ['cases', 'evidence', 'counter', 'reading', 'analysis'];

export const bus = new EventEmitter();
bus.setMaxListeners(500);

class Cancelled extends Error {}

function freshSteps(kind) {
  return STEPS.filter(([k]) => kind !== 'check' || CHECK_STEPS.includes(k)).map(([key, label]) => ({ key, label, agent: TEAM[key]?.name || null, job: TEAM[key]?.job || null, actions: [], status: 'waiting', detail: '', startedAt: null, finishedAt: null }));
}

export async function startRun(ctx, inv, { trigger = 'manual' } = {}) {
  if (!inv.plan || !inv.plan_confirmed_at) throw badRequest('Confirm the investigation plan before running it.');
  if (!inv.plan.drugs?.length) throw badRequest('The plan needs at least one medicine.');
  if (inv.run_state === 'running') throw conflict('This investigation is already running.');
  const kind = trigger === 'watch' ? 'check' : 'full';
  if (kind === 'full' && ['pending_review', 'reviewed', 'archived'].includes(inv.status)) {
    throw conflict(inv.status === 'archived' ? 'Archived investigations cannot be run.' : 'Reopen the investigation before running it again, so the reviewed version is kept intact.');
  }
  const n = (await one('SELECT COALESCE(MAX(run_number),0)+1 AS n FROM runs WHERE investigation_id=$1', [inv.id])).n;
  const run = await one(`INSERT INTO runs (org_id, investigation_id, run_number, trigger, plan, plan_version, steps, started_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [inv.org_id, inv.id, n, trigger, JSON.stringify(inv.plan), inv.plan_version, JSON.stringify(freshSteps(kind)), ctx?.user?.id || null]);
  if (kind === 'full') {
    await q(`UPDATE investigations SET run_state='running', status = CASE WHEN status IN ('draft') THEN 'in_progress' ELSE status END, updated_at=now() WHERE id=$1`, [inv.id]);
  }
  await audit(ctx, kind === 'check' ? 'investigation.checked_for_changes' : 'investigation.run_started', { orgId: inv.org_id, objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: run ${n} started${trigger === 'watch' ? ' (automatic check)' : ''}`, details: { runId: run.id, planVersion: inv.plan_version } });
  execute(ctx, inv, run, kind).catch((e) => console.error('[run] unexpected', e));
  return run;
}

export async function cancelRun(runId) {
  await q('UPDATE runs SET cancel_requested=true WHERE id=$1 AND status=$2', [runId, 'running']);
}

async function execute(ctx, inv, run, kind) {
  const plan = run.plan;
  const usage = newUsage();
  const steps = run.steps;
  const coverage = [];
  const emit = (type, extra = {}) => bus.emit(`run:${run.id}`, { type, runId: run.id, steps, ...extra });
  const save = () => q('UPDATE runs SET steps=$2, coverage=$3 WHERE id=$1', [run.id, JSON.stringify(steps), JSON.stringify(coverage)]);
  const step = (key) => steps.find((s) => s.key === key);
  const checkCancel = async () => {
    const r = await one('SELECT cancel_requested FROM runs WHERE id=$1', [run.id]);
    if (r?.cancel_requested) throw new Cancelled();
  };
  const begin = async (key, detail = '') => {
    await checkCancel();
    Object.assign(step(key), { status: 'running', detail, startedAt: new Date().toISOString() });
    await save(); emit('step', { step: key });
  };
  const progress = (key) => (detail) => { step(key).detail = detail; emit('step', { step: key }); };
  // Agents report each action; the timeline shows the latest ones live.
  const act = (key) => (a) => { const st = step(key); st.actions = [...(st.actions || []), a].slice(-12); st.detail = a.detail; emit('step', { step: key }); };
  const finish = async (key, detail, status = 'done') => {
    Object.assign(step(key), { status, detail, finishedAt: new Date().toISOString() });
    await save(); emit('step', { step: key });
  };

  let current = 'cases';
  try {
    await begin('cases', 'Counting reports');
    const cohort = await gatherCases(plan, { orgId: inv.org_id, onProgress: progress('cases') });
    coverage.push(...cohort.coverage);
    const fdaOk = cohort.fda?.available;
    await finish('cases', fdaOk ? `${cohort.fda.pairTotal.toLocaleString('en-US')} matching FDA reports${cohort.org?.total ? ` and ${cohort.org.total} of your organisation’s cases` : ''}` : (cohort.fda ? 'FDA reports could not be reached — continuing with other sources' : 'Case reports not selected'), fdaOk || !cohort.fda ? 'done' : 'partial');

    current = 'evidence';
    await begin('evidence', 'Searching');
    const ev = await gatherEvidence(plan, { orgId: inv.org_id, onProgress: progress('evidence') });
    coverage.push(...ev.coverage);
    cohort.label = ev.label;
    const lit = ev.items.filter((i) => i.sourceKind === 'literature').length;
    await finish('evidence', `${ev.items.length} passages selected (${lit} from literature); ${ev.excluded.length} items set aside with reasons`, ev.coverage.some((c) => c.status === 'unavailable') ? 'partial' : 'done');

    // Counter-evidence agent: extra searches for evidence against or limiting the association.
    const agentRecord = {};
    const literatureOn = plan.sources.literature !== false;
    current = 'counter';
    await begin('counter', 'Planning searches');
    if (literatureOn) {
      const previous = kind === 'check' ? await previousAgents(inv.id, run.id) : null;
      const counter = await counterEvidenceAgent({ plan, evidence: ev.items, usage, orgId: inv.org_id, reuse: previous?.counter?.searches, onAction: act('counter') });
      ev.items.push(...counter.items);
      ev.excluded.push(...counter.excluded);
      agentRecord.counter = { searches: counter.searches, planner: counter.planner, added: counter.items.length, setAside: counter.excluded.length, actions: counter.actions };
      coverage.push({ source: 'Counter-evidence searches (PubMed)', status: counter.reached ? 'searched' : 'unavailable', detail: `${counter.searches.length} targeted searches; ${counter.items.length} additional studies added` });
      await finish('counter', `${counter.items.length} additional ${counter.items.length === 1 ? 'study' : 'studies'} found by ${Math.min(counter.searches.length, 4)} targeted searches`, counter.reached ? 'done' : 'partial');
    } else await finish('counter', 'Not run: literature is excluded from this investigation', 'skipped');

    // Full-text reader: reads open-access studies beyond the abstract.
    current = 'reading';
    await begin('reading', 'Checking which studies are free to read');
    if (literatureOn) {
      const reader = await fullTextReaderAgent({ plan, evidence: ev.items, onAction: act('reading') });
      const { drugNames, phrases } = searchTerms(plan);
      for (const it of ev.items) if (it.metadata?.fullText) it.highlight = highlights(it.passage, [...drugNames, ...phrases]);
      agentRecord.reading = { read: reader.read, articles: reader.articles, actions: reader.actions };
      await finish('reading', reader.read ? `Full text read for ${reader.read} ${reader.read === 1 ? 'study' : 'studies'}` : 'No open-access full text added; abstracts are used');
    } else await finish('reading', 'Not run: literature is excluded from this investigation', 'skipped');
    await q('UPDATE runs SET agents=$2 WHERE id=$1', [run.id, JSON.stringify(agentRecord)]);

    current = 'analysis';
    await begin('analysis', 'Calculating');
    const regActions = regulatoryActionsFor(plan);
    const analysis = analyse(plan, cohort, regActions);
    const cohortStore = { ...cohort, fda: cohort.fda ? { ...cohort.fda, trendPair: undefined, trendDrug: undefined } : null };
    await q('UPDATE runs SET cohort=$2, analysis=$3 WHERE id=$1', [run.id, JSON.stringify(cohortStore), JSON.stringify(analysis)]);
    await finish('analysis', `${analysis.metrics.length} figures calculated; ${analysis.quality.flags.length} data-quality notes`);

    if (kind === 'full') {
      // Reproducibility auditor: a second, independent implementation re-calculates every ratio.
      current = 'reproduce';
      await begin('reproduce', 'Preparing the independent check');
      const rep = await reproduceFigures(analysis.metrics, { onAction: act('reproduce') });
      agentRecord.reproduce = { status: rep.status, where: rep.where || null, isolated: rep.isolated ?? null, python: rep.python || null, rows: rep.rows, message: rep.message, actions: rep.actions };
      analysis.reproducibility = { status: rep.status, where: rep.where || null, isolated: rep.isolated ?? null, rows: rep.rows, message: rep.message };
      if (rep.status === 'mismatch') analysis.quality.flags.unshift({ level: 'caution', text: rep.message });
      if (rep.status !== 'nothing_to_check') coverage.push({ source: 'Independent re-calculation of ratios', status: rep.status === 'not_run' ? 'not selected' : 'searched', detail: rep.message });
      await q('UPDATE runs SET agents=$2, analysis=$3 WHERE id=$1', [run.id, JSON.stringify(agentRecord), JSON.stringify(analysis)]);
      await finish('reproduce', rep.message, rep.status === 'verified' || rep.status === 'nothing_to_check' ? 'done' : rep.status === 'not_run' ? 'skipped' : 'partial');
    }

    // Store evidence with stable references.
    let e = 0; let x = 0;
    const evidence = ev.items.map((it) => ({ ...it, ref: `E${++e}`, included: true }));
    for (const it of evidence) await insertEvidence(inv, run, it);
    for (const ex of ev.excluded) await insertEvidence(inv, run, { ...ex, ref: `X${++x}`, included: false, exclusionReason: ex.reason, passage: ex.passage || '', sourceName: ex.sourceName || ex.sourceKind });

    if (kind === 'check') {
      await completeRun(ctx, inv, run, { analysis, evidence, coverage, usage, kind });
      emit('done', { status: 'completed' });
      return;
    }

    current = 'weighing';
    await begin('weighing', `Assessing ${evidence.length} passages`);
    const weights = await weighEvidence(plan, evidence, usage);
    const byRef = new Map(weights.map((w) => [w.id, w]));
    for (const it of evidence) {
      const w = byRef.get(it.ref);
      if (!w) continue;
      it.stance = w.stance === 'not_relevant' ? 'inconclusive' : w.stance;
      it.stanceReason = w.reason;
      it.keyFinding = w.keyFinding;
      if (w.stance === 'not_relevant') { it.included = false; it.exclusionReason = `Judged not relevant to the question: ${w.reason}`; }
      await q('UPDATE evidence_items SET stance=$2, stance_reason=$3, included=$4, exclusion_reason=$5, metadata = metadata || $6::jsonb WHERE run_id=$1 AND ref=$7',
        [run.id, it.stance, it.stanceReason, it.included, it.exclusionReason || null, JSON.stringify({ keyFinding: it.keyFinding, weighedBy: w.method }), it.ref]);
    }
    const counts = { supporting: 0, contradicting: 0, inconclusive: 0 };
    for (const it of evidence.filter((i) => i.included)) counts[it.stance] = (counts[it.stance] || 0) + 1;
    await finish('weighing', `${counts.supporting} supporting, ${counts.contradicting} contradicting, ${counts.inconclusive} inconclusive`);

    current = 'writing';
    await begin('writing', 'Drafting');
    let brief = await writeBrief(plan, analysis, evidence, cohort, coverage, usage);
    await finish('writing', brief.writtenBy === 'assisted' ? 'Draft written' : 'Brief built from figures and source passages');

    current = 'checking';
    await begin('checking', 'Checking statements');
    brief = ensureBalance(brief, evidence, coverage);
    brief = await verifyBrief(brief, evidence, analysis.metrics, usage, { onProgress: progress('checking') });
    const v = brief.verification;
    await finish('checking', `${v.supported} of ${v.statements} statements fully supported${v.partly ? `, ${v.partly} need confirmation` : ''}${v.removed ? `, ${v.removed} removed` : ''}`);

    current = 'review';
    await begin('review', 'Reviewing');
    const att = attention(plan, analysis, evidence, cohort, ev.label);
    brief.attention = att;
    brief.coverage = coverage;
    await completeRun(ctx, inv, run, { analysis, evidence, coverage, usage, kind, brief, attention: att });
    await finish('review', att.level === 'high' ? 'Suggested priority: high — see reasons' : `Suggested priority: ${att.level}`);
    emit('done', { status: 'completed' });
  } catch (err) {
    const cancelled = err instanceof Cancelled;
    const st = step(current);
    if (st) Object.assign(st, { status: cancelled ? 'cancelled' : 'failed', detail: cancelled ? 'Stopped on request' : 'Something went wrong in this step. Results gathered so far are kept; you can run it again.', finishedAt: new Date().toISOString() });
    for (const s of steps) if (s.status === 'waiting') s.status = 'skipped';
    await q(`UPDATE runs SET status=$2, steps=$3, coverage=$4, usage=$5, error=$6, finished_at=now() WHERE id=$1`,
      [run.id, cancelled ? 'cancelled' : 'failed', JSON.stringify(steps), JSON.stringify(coverage), JSON.stringify(usage), cancelled ? null : String(err.stack || err.message).slice(0, 2000)]);
    if (kind === 'full') await q(`UPDATE investigations SET run_state=$2, updated_at=now() WHERE id=$1`, [inv.id, cancelled ? 'cancelled' : 'failed']);
    if (!cancelled) console.error('[run] failed', err);
    await audit(ctx, cancelled ? 'investigation.run_cancelled' : 'investigation.run_failed', { orgId: inv.org_id, objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: run ${run.run_number} ${cancelled ? 'stopped' : 'did not finish'} at "${st?.label}"` });
    emit('done', { status: cancelled ? 'cancelled' : 'failed' });
  }
}

/** The previous completed run's agent record (for repeating the same searches). */
async function previousAgents(invId, runId) {
  const r = await one(`SELECT agents FROM runs WHERE investigation_id=$1 AND id<>$2 AND status IN ('completed','partial') AND agents IS NOT NULL ORDER BY run_number DESC LIMIT 1`, [invId, runId]);
  return r?.agents || null;
}

async function insertEvidence(inv, run, it) {
  await q(`INSERT INTO evidence_items (org_id, investigation_id, run_id, ref, document_id, chunk_id, source_kind, source_name, external_id, title, url,
    published_at, jurisdiction, study_type, passage, highlight, content_hash, relevance, retrieval_reason, lane, stance, quality_tier, quality_reason,
    included, exclusion_reason, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
  [inv.org_id, inv.id, run.id, it.ref, it.documentId || null, it.chunkId || null, it.sourceKind, it.sourceName || it.sourceKind, it.externalId || null, it.title || 'Untitled',
    it.url || null, it.publishedAt ? String(it.publishedAt) : null, it.jurisdiction || null, it.studyType || null, it.passage || '', JSON.stringify(it.highlight || []),
    it.contentHash || null, it.relevance ?? null, it.retrievalReason || null, it.lane || 'support', 'inconclusive', it.qualityTier || null, it.qualityReason || null,
    it.included, it.exclusionReason || null, JSON.stringify({ ...(it.metadata || {}), passageStart: it.passageStart ?? null })]);
}

function fingerprintOf(evidence, analysis) {
  return hashObject({
    evidence: evidence.filter((e) => e.included).map((e) => [e.sourceKind, e.externalId, e.contentHash]).sort(),
    metrics: analysis.metrics.map((m) => [m.key, m.value]),
  });
}

/** Plain-language comparison with the previous completed run. */
export async function diffRuns(prevRunId, currRunId) {
  if (!prevRunId) return null;
  const [prev, curr] = await Promise.all([one('SELECT * FROM runs WHERE id=$1', [prevRunId]), one('SELECT * FROM runs WHERE id=$1', [currRunId])]);
  if (!prev || !curr) return null;
  const [pe, ce] = await Promise.all([
    many('SELECT * FROM evidence_items WHERE run_id=$1 AND included', [prevRunId]),
    many('SELECT * FROM evidence_items WHERE run_id=$1 AND included', [currRunId]),
  ]);
  const key = (e) => `${e.source_kind}:${e.external_id}:${e.metadata?.section || ''}`;
  const pm = new Map(pe.map((e) => [key(e), e]));
  // "Found" includes sources the evidence assessor set aside as not relevant: automatic re-checks skip
  // that assessment, so comparing only included sources would report the same studies as new or gone.
  const foundSql = `SELECT source_kind, external_id, metadata, ref, title, stance FROM evidence_items WHERE run_id=$1 AND (included OR exclusion_reason LIKE 'Judged not relevant%')`;
  const [pf, cf] = await Promise.all([many(foundSql, [prevRunId]), many(foundSql, [currRunId])]);
  const pfKeys = new Set(pf.map(key));
  const cfKeys = new Set(cf.map(key));
  const added = ce.filter((e) => !pfKeys.has(key(e))).map((e) => ({ ref: e.ref, title: e.title, kind: e.source_kind, stance: e.stance }));
  const removed = pf.filter((e) => !cfKeys.has(key(e))).map((e) => ({ title: e.title, kind: e.source_kind }));
  const changedStance = ce.filter((e) => pm.has(key(e)) && pm.get(key(e)).stance !== e.stance && curr.trigger !== 'watch')
    .map((e) => ({ ref: e.ref, title: e.title, from: pm.get(key(e)).stance, to: e.stance }));
  const updatedSource = ce.filter((e) => pm.has(key(e)) && pm.get(key(e)).content_hash !== e.content_hash).map((e) => ({ ref: e.ref, title: e.title }));
  const pmet = new Map((prev.analysis?.metrics || []).map((m) => [m.key, m]));
  const metricChanges = (curr.analysis?.metrics || []).filter((m) => pmet.has(m.key) && pmet.get(m.key).display !== m.display)
    .map((m) => ({ label: m.label, from: pmet.get(m.key).display, to: m.display }));
  const total = added.length + removed.length + changedStance.length + updatedSource.length + metricChanges.length;
  return { comparedWithRun: prev.run_number, comparedAt: prev.finished_at, added, removed, changedStance, updatedSource, metricChanges, total };
}

async function completeRun(ctx, inv, run, { analysis, evidence, coverage, usage, kind, brief, attention: att }) {
  const prevRun = await one(`SELECT id FROM runs WHERE investigation_id=$1 AND status IN ('completed','partial') AND id<>$2 ORDER BY run_number DESC LIMIT 1`, [inv.id, run.id]);
  const partial = coverage.some((c) => c.status === 'unavailable');
  const engine = {
    analyticsVersion: analysis.methodVersion,
    writtenBy: brief?.writtenBy || null,
    models: Object.keys(usage.models),
    searchModel: config.embeddings.enabled ? config.embeddings.model : null,
    sourcesRetrievedAt: new Date().toISOString(),
  };
  await q(`UPDATE runs SET status=$2, coverage=$3, usage=$4, engine=$5, fingerprint=$6, finished_at=now() WHERE id=$1`,
    [run.id, partial ? 'partial' : 'completed', JSON.stringify(coverage), JSON.stringify(usage), JSON.stringify(engine), fingerprintOf(evidence, analysis)]);
  const diff = await diffRuns(prevRun?.id, run.id);
  if (diff) await q('UPDATE runs SET diff=$2 WHERE id=$1', [run.id, JSON.stringify(diff)]);

  const people = await investigationPeople(inv.id);
  if (kind === 'check') {
    await q('UPDATE investigations SET watch_last_at=now() WHERE id=$1', [inv.id]);
    if (diff?.total) {
      await notify(inv.org_id, people, { kind: 'watch', title: `New information for ${inv.ref}`, body: `${diff.added.length} new sources and ${diff.metricChanges.length} changed figures since the last run.`, link: `/investigations/${inv.id}?tab=history` });
    }
    await audit(ctx, 'investigation.change_check_completed', { orgId: inv.org_id, objectType: 'investigation', objectId: inv.id, summary: `${inv.ref}: automatic check — ${diff?.total ? `${diff.total} changes found` : 'no changes'}` });
    return;
  }

  const ver = (await one('SELECT COALESCE(MAX(version),0)+1 AS v FROM briefs WHERE investigation_id=$1', [inv.id])).v;
  await q(`INSERT INTO briefs (org_id, investigation_id, run_id, version, origin, content, verification, change_note) VALUES ($1,$2,$3,$4,'system',$5,$6,$7)`,
    [inv.org_id, inv.id, run.id, ver, JSON.stringify(brief), JSON.stringify(brief.verification || {}), `Prepared from run ${run.run_number}`]);
  await q(`UPDATE investigations SET current_run_id=$2, current_brief_version=$3, attention=$4, run_state=$5, updated_at=now(),
           status = CASE WHEN status='changes_requested' THEN 'changes_requested' ELSE 'in_progress' END WHERE id=$1`,
  [inv.id, run.id, ver, JSON.stringify(att), partial ? 'partial' : 'completed']);
  await notify(inv.org_id, people, {
    kind: 'run', title: `${inv.ref} is ready`, body: att.level === 'high' ? 'Suggested priority is high — please review the reasons.' : 'The investigation brief is ready to read.', link: `/investigations/${inv.id}`,
  }, ctx?.user?.id);
  await audit(ctx, 'investigation.run_completed', { orgId: inv.org_id, objectType: 'investigation', objectId: inv.id,
    summary: `${inv.ref}: run ${run.run_number} completed; brief version ${ver} prepared`, details: { runId: run.id, briefVersion: ver, verification: brief.verification, usage: { calls: usage.calls, estimatedUsd: Number(usage.estimatedUsd.toFixed(4)) } } });
}

/** Resume-safety: mark runs left "running" by a restart as interrupted. */
export async function recoverInterruptedRuns() {
  const stuck = await many(`SELECT id, investigation_id FROM runs WHERE status='running'`);
  for (const r of stuck) {
    await q(`UPDATE runs SET status='failed', error='Interrupted by a server restart', finished_at=now() WHERE id=$1`, [r.id]);
    await q(`UPDATE investigations SET run_state='failed' WHERE id=$1 AND run_state='running'`, [r.investigation_id]);
  }
}

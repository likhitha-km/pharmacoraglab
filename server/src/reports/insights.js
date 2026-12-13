/**
 * Reports: a catalogue of widgets (charts, figures and tables) that people combine into
 * their own reports. Every widget is computed on the server for the person asking:
 * investigation widgets only count investigations that person can see, and
 * organisation-wide widgets (activity log, usage, workload) need the matching permission.
 * A shared report therefore never shows anyone more than their own role allows.
 */
import { many, one } from '../db/index.js';
import { has, visibleInvestigationsSql } from '../permissions/index.js';

const OPEN = ['draft', 'in_progress', 'changes_requested', 'pending_review'];
const STATUS_LABEL = { draft: 'Draft', in_progress: 'In progress', changes_requested: 'Changes requested', pending_review: 'Waiting for review', reviewed: 'Signed off', archived: 'Archived' };
const PRIORITY_LABEL = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };
const STRENGTH = [['strong', 'Strong'], ['moderate', 'Moderate'], ['limited', 'Limited'], ['insufficient', 'Insufficient'], ['none', 'No brief yet']];
const DECISION_LABEL = { approved: 'Approved', changes_requested: 'Changes requested', returned: 'Returned for more investigation', rejected: 'Rejected' };

const REPRO_LABEL = { verified: 'Matched exactly', mismatch: 'Did not match', not_run: 'Not re-calculated', nothing_to_check: 'Nothing to check' };
const anyOf = (...perms) => (ctx) => perms.some((p) => has(ctx, p));

/** Who may add each widget, and what it shows. `period: true` means the date range applies. */
export const WIDGETS = [
  { id: 'kpis', title: 'Headline figures', description: 'Open, waiting for review, signed off in the period, overdue and needing attention.', kind: 'figures', period: true },
  { id: 'status_mix', title: 'Investigations by status', description: 'Where every investigation stands now.', kind: 'bars' },
  { id: 'priority_open', title: 'Open work by priority', description: 'Open investigations by priority, split by how far along they are.', kind: 'stacked' },
  { id: 'throughput', title: 'Opened and signed off over time', description: 'New investigations, briefs sent for review and briefs signed off, per week or month.', kind: 'line', period: true },
  { id: 'signal_strength', title: 'Signal strength across investigations', description: 'Reporting odds ratio with its 95% range for each investigation (forest plot, log scale). Screening figures, not proof of cause.', kind: 'forest' },
  { id: 'assessment_mix', title: 'Strength of evidence', description: 'The evidence-strength judgement in each investigation’s latest brief.', kind: 'bars' },
  { id: 'evidence_balance', title: 'Evidence for and against', description: 'Supporting, contradicting and inconclusive passages in each investigation’s latest run.', kind: 'stacked' },
  { id: 'source_mix', title: 'Where the evidence comes from', description: 'Passages kept in latest runs, by source type.', kind: 'bars' },
  { id: 'verification', title: 'Checking and re-calculation', description: 'Statements confirmed or removed by the fact-checker, and figures re-calculated independently.', kind: 'figures' },
  { id: 'top_medicines', title: 'Most investigated medicines', description: 'Medicines named in investigation plans.', kind: 'bars' },
  { id: 'top_reactions', title: 'Most investigated reactions', description: 'Reactions named in investigation plans.', kind: 'bars' },
  { id: 'run_outcomes', title: 'Agent runs', description: 'Runs per week or month by outcome, with typical run time.', kind: 'stacked', period: true },
  { id: 'review_turnaround', title: 'Review turnaround', description: 'Days from sending a brief for review to the decision, decisions made, and how long briefs have been waiting.', kind: 'histogram', period: true,
    allowed: anyOf('review.perform', 'report.approve', 'investigation.assign', 'audit.view') },
  { id: 'workload', title: 'Workload by person', description: 'Open investigations each owner holds, by stage.', kind: 'stacked',
    allowed: anyOf('investigation.view_all', 'investigation.assign') },
  { id: 'audit_activity', title: 'Recorded activity', description: 'Entries in the tamper-evident activity log, by kind.', kind: 'stacked', period: true, allowed: anyOf('audit.view') },
  { id: 'usage_cost', title: 'Runs and estimated cost', description: 'Runs and estimated language-model cost per month for the whole organisation.', kind: 'bars', period: true, allowed: anyOf('usage.view') },
];
const BY_ID = new Map(WIDGETS.map((w) => [w.id, w]));
export const widgetAllowed = (ctx, id) => { const w = BY_ID.get(id); return !!w && (!w.allowed || w.allowed(ctx)); };

/** Starting points, one per role. People pick one, then add, remove and reorder widgets. */
export const PRESETS = [
  { id: 'lead', roles: ['pv_lead'], name: 'Safety portfolio', description: 'For safety leads: what is open, how strong the signals are, who holds the work and how fast reviews move.',
    widgets: ['kpis', 'signal_strength', 'priority_open', 'throughput', 'workload', 'review_turnaround', 'assessment_mix'] },
  { id: 'investigator', roles: ['investigator'], name: 'My investigations', description: 'For investigators: your own investigations, their signals, the balance of evidence and how checking went.',
    widgets: ['kpis', 'signal_strength', 'status_mix', 'evidence_balance', 'verification', 'top_reactions'], filters: { owner: 'me' } },
  { id: 'reviewer', roles: ['medical_reviewer'], name: 'Review workload', description: 'For medical reviewers: what is waiting, how long reviews take and how well the briefs were checked.',
    widgets: ['kpis', 'review_turnaround', 'assessment_mix', 'verification', 'evidence_balance'] },
  { id: 'auditor', roles: ['auditor'], name: 'Oversight and compliance', description: 'For auditors: recorded activity, review decisions, checking and agent runs.',
    widgets: ['kpis', 'audit_activity', 'review_turnaround', 'verification', 'run_outcomes', 'status_mix'] },
  { id: 'admin', roles: ['org_admin'], name: 'Adoption and usage', description: 'For organisation admins: activity, runs, cost and workload across the organisation.',
    widgets: ['kpis', 'throughput', 'usage_cost', 'run_outcomes', 'workload', 'audit_activity'] },
  { id: 'overview', roles: ['viewer'], name: 'Overview', description: 'The investigations shared with you at a glance.',
    widgets: ['kpis', 'status_mix', 'assessment_mix', 'signal_strength', 'top_medicines'] },
];

export function catalogFor(ctx) {
  const widgets = WIDGETS.map(({ allowed, ...w }) => ({ ...w, available: !allowed || allowed(ctx) }));
  const roleKey = ctx.membership?.role_key || null;
  const presets = PRESETS.map((p) => ({ ...p, widgets: p.widgets.filter((id) => widgetAllowed(ctx, id)), forYourRole: p.roles.includes(roleKey) }));
  const suggested = presets.find((p) => p.forYourRole)?.id || 'overview';
  return { widgets, presets, suggested };
}

// ─── Filters ────────────────────────────────────────────────────────────────
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isUuid = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

export function normaliseFilters(f = {}) {
  const today = new Date().toISOString().slice(0, 10);
  // A rolling period (days back from today) stays rolling when a report is saved.
  const rolling = Number.isInteger(f.period) && f.period >= 1 && f.period <= 3650 ? f.period : (isDate(f.from) ? null : 90);
  let to = rolling ? today : (isDate(f.to) ? f.to : today);
  let from = rolling ? new Date(Date.parse(today) - (rolling - 1) * 864e5).toISOString().slice(0, 10) : f.from;
  if (from > to) [from, to] = [to, from];
  const list = (v, ok) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []).filter((x) => ok.includes(x));
  return {
    from, to, period: rolling || 'custom',
    owner: f.owner === 'me' ? 'me' : isUuid(f.owner) ? f.owner : 'all',
    teamId: isUuid(f.teamId) ? f.teamId : null,
    priority: list(f.priority, Object.keys(PRIORITY_LABEL)),
    status: list(f.status, Object.keys(STATUS_LABEL)),
    medicine: typeof f.medicine === 'string' ? f.medicine.trim().toLowerCase().slice(0, 80) : '',
    includeArchived: f.includeArchived === true || f.includeArchived === 'true',
  };
}

/** WHERE clause for the investigations this person can see that match the filters. */
function scope(ctx, f, params, alias = 'i') {
  const w = [visibleInvestigationsSql(ctx, params, alias)];
  if (f.owner === 'me') { params.push(ctx.user.id); w.push(`${alias}.owner_id = $${params.length}`); }
  else if (f.owner !== 'all') { params.push(f.owner); w.push(`${alias}.owner_id = $${params.length}::uuid`); }
  if (f.teamId) { params.push(f.teamId); w.push(`${alias}.team_id = $${params.length}::uuid`); }
  if (f.priority.length) { params.push(f.priority); w.push(`${alias}.priority = ANY($${params.length}::text[])`); }
  if (f.status.length) { params.push(f.status); w.push(`${alias}.status = ANY($${params.length}::text[])`); }
  else if (!f.includeArchived) w.push(`${alias}.status <> 'archived'`);
  if (f.medicine) { params.push(`%${f.medicine}%`); w.push(`lower(COALESCE(${alias}.plan->'drugs','[]'::jsonb)::text) LIKE $${params.length}`); }
  return w.join(' AND ');
}

/** Week buckets for up to 26 weeks, otherwise months. Keys match date_trunc output. */
function buckets(f) {
  const days = (Date.parse(f.to) - Date.parse(f.from)) / 864e5 + 1;
  const unit = days > 182 ? 'month' : 'week';
  const out = [];
  const d = new Date(`${f.from}T00:00:00Z`);
  if (unit === 'week') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); else d.setUTCDate(1);
  const end = Date.parse(`${f.to}T00:00:00Z`);
  while (d.getTime() <= end && out.length < 60) {
    out.push(d.toISOString().slice(0, 10));
    if (unit === 'week') d.setUTCDate(d.getUTCDate() + 7); else d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return { unit, keys: out };
}
const range = (params, f) => { params.push(f.from, f.to); return [`$${params.length - 1}::date`, `($${params.length}::date + 1)`]; };
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

/** Latest finished run per visible investigation, joined to the investigation. */
async function latestRuns(ctx, f, cols) {
  const p = [];
  const w = scope(ctx, f, p);
  return many(`SELECT i.id, i.ref, i.title, ${cols} FROM investigations i
    JOIN LATERAL (SELECT * FROM runs r WHERE r.investigation_id = i.id AND r.status IN ('completed','partial') ORDER BY r.run_number DESC LIMIT 1) r ON true
    WHERE ${w} ORDER BY i.updated_at DESC LIMIT 200`, p);
}

// ─── Widgets ────────────────────────────────────────────────────────────────
const COMPUTE = {
  async kpis(ctx, f) {
    const p = [];
    const w = scope(ctx, f, p);
    const [from, to] = range(p, f);
    const c = await one(`SELECT
        count(*) FILTER (WHERE i.status IN ('draft','in_progress','changes_requested','pending_review'))::int AS open,
        count(*) FILTER (WHERE i.status = 'pending_review')::int AS waiting,
        count(*) FILTER (WHERE i.due_date < current_date AND i.status NOT IN ('reviewed','archived'))::int AS overdue,
        count(*) FILTER (WHERE i.attention->>'level' = 'high' AND i.status NOT IN ('reviewed','archived'))::int AS attention,
        count(*) FILTER (WHERE i.created_at >= ${from} AND i.created_at < ${to})::int AS opened
      FROM investigations i WHERE ${w}`, p) || {};
    const p2 = [];
    const w2 = scope(ctx, f, p2);
    const [f2, t2] = range(p2, f);
    const signed = await one(`SELECT count(DISTINCT ra.investigation_id)::int AS n FROM review_actions ra JOIN investigations i ON i.id = ra.investigation_id
      WHERE ${w2} AND ra.action = 'approved' AND ra.created_at >= ${f2} AND ra.created_at < ${t2}`, p2);
    const figures = [
      { key: 'open', label: 'Open investigations', value: c.open || 0 },
      { key: 'waiting', label: 'Waiting for review', value: c.waiting || 0 },
      { key: 'opened', label: 'Opened in the period', value: c.opened || 0 },
      { key: 'signed', label: 'Signed off in the period', value: signed?.n || 0 },
      { key: 'overdue', label: 'Overdue', value: c.overdue || 0, tone: c.overdue ? 'warn' : null },
      { key: 'attention', label: 'Needing attention', value: c.attention || 0, tone: c.attention ? 'warn' : null },
    ];
    return { figures, rows: figures.map(({ label, value }) => ({ Figure: label, Value: value })) };
  },

  async status_mix(ctx, f) {
    const p = [];
    const rows = await many(`SELECT i.status, count(*)::int AS n FROM investigations i WHERE ${scope(ctx, f, p)} GROUP BY 1`, p);
    const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    const data = Object.keys(STATUS_LABEL).filter((k) => by[k] || OPEN.includes(k) || k === 'reviewed').map((k) => ({ key: k, label: STATUS_LABEL[k], value: by[k] || 0 }));
    return { data, rows: data.map((d) => ({ Status: d.label, Investigations: d.value })) };
  },

  async priority_open(ctx, f) {
    const p = [];
    const rows = await many(`SELECT i.priority, i.status, count(*)::int AS n FROM investigations i WHERE ${scope(ctx, f, p)} AND i.status = ANY($${p.push(OPEN)}::text[]) GROUP BY 1, 2`, p);
    const series = OPEN.map((k) => ({ key: k, label: STATUS_LABEL[k] }));
    const data = Object.keys(PRIORITY_LABEL).map((pr) => {
      const row = { key: pr, label: PRIORITY_LABEL[pr] };
      for (const s of OPEN) row[s] = rows.find((r) => r.priority === pr && r.status === s)?.n || 0;
      return row;
    });
    return { series, data, rows: data.map((d) => ({ Priority: d.label, ...Object.fromEntries(series.map((s) => [s.label, d[s.key]])) })) };
  },

  async throughput(ctx, f) {
    const { unit, keys } = buckets(f);
    const p = [];
    const w = scope(ctx, f, p);
    const [from, to] = range(p, f);
    const opened = await many(`SELECT to_char(date_trunc('${unit}', i.created_at), 'YYYY-MM-DD') AS k, count(*)::int AS n FROM investigations i
      WHERE ${w} AND i.created_at >= ${from} AND i.created_at < ${to} GROUP BY 1`, p);
    const p2 = [];
    const w2 = scope(ctx, f, p2);
    const [f2, t2] = range(p2, f);
    const acts = await many(`SELECT to_char(date_trunc('${unit}', ra.created_at), 'YYYY-MM-DD') AS k, ra.action, count(*)::int AS n
      FROM review_actions ra JOIN investigations i ON i.id = ra.investigation_id
      WHERE ${w2} AND ra.action IN ('submitted','approved') AND ra.created_at >= ${f2} AND ra.created_at < ${t2} GROUP BY 1, 2`, p2);
    const get = (arr, k, a) => arr.find((r) => r.k === k && (!a || r.action === a))?.n || 0;
    const data = keys.map((k) => ({ period: k, opened: get(opened, k), submitted: get(acts, k, 'submitted'), signed: get(acts, k, 'approved') }));
    const series = [{ key: 'opened', label: 'Opened' }, { key: 'submitted', label: 'Sent for review' }, { key: 'signed', label: 'Signed off' }];
    return { unit, series, data, rows: data.map((d) => ({ [unit === 'week' ? 'Week starting' : 'Month']: d.period, Opened: d.opened, 'Sent for review': d.submitted, 'Signed off': d.signed })) };
  },

  async signal_strength(ctx, f) {
    const rows = await latestRuns(ctx, f, `i.plan, r.analysis->'screening'->'primary' AS dp, r.analysis->'reproducibility'->>'status' AS repro`);
    const drug = (plan) => (plan?.drugs || []).map((d) => d.display || d.name).filter(Boolean).join(' + ');
    const reaction = (plan) => (plan?.events || []).map((e) => e.phrase).filter(Boolean)[0] || '';
    const data = rows.filter((r) => r.dp && r.dp.valid && Number(r.dp.ror) > 0 && Number(r.dp.rorLow) > 0).map((r) => {
      const dp = r.dp;
      const evans = Number(dp.prr) >= 2 && Number(dp.chi2) >= 4 && Number(dp.a) >= 3;
      return { id: r.id, ref: r.ref, label: `${drug(r.plan) || r.title}${reaction(r.plan) ? ` · ${reaction(r.plan)}` : ''}`, title: r.title,
        ror: Number(dp.ror), low: Number(dp.rorLow), high: Number(dp.rorHigh), prr: Number(dp.prr), chi2: Number(dp.chi2), reports: Number(dp.a),
        evans, aboveOne: Number(dp.rorLow) > 1, reproduced: r.repro || 'not_run' };
    }).sort((a, b) => b.ror - a.ror).slice(0, 20);
    const withoutFigures = rows.length - data.length;
    return { data, withoutFigures, rows: data.map((d) => ({ Investigation: d.ref, Signal: d.label, 'Reports (a)': d.reports, ROR: d.ror, 'ROR 95% low': d.low, 'ROR 95% high': d.high, PRR: d.prr, 'Chi-squared': d.chi2, 'Meets Evans criteria': d.evans ? 'Yes' : 'No', 'Independent re-calculation': REPRO_LABEL[d.reproduced] || 'Not re-calculated' })) };
  },

  async assessment_mix(ctx, f) {
    const p = [];
    const rows = await many(`SELECT COALESCE((SELECT b.content->'assessment'->>'strength' FROM briefs b WHERE b.investigation_id = i.id ORDER BY b.version DESC LIMIT 1), 'none') AS s, count(*)::int AS n
      FROM investigations i WHERE ${scope(ctx, f, p)} GROUP BY 1`, p);
    const by = Object.fromEntries(rows.map((r) => [r.s, r.n]));
    const data = STRENGTH.map(([k, label]) => ({ key: k, label, value: by[k] || 0 }));
    return { data, rows: data.map((d) => ({ 'Strength of evidence': d.label, Investigations: d.value })) };
  },

  async evidence_balance(ctx, f) {
    const p = [];
    const w = scope(ctx, f, p);
    const rows = await many(`SELECT i.id, i.ref, i.title,
        count(*) FILTER (WHERE e.stance = 'supporting')::int AS supporting,
        count(*) FILTER (WHERE e.stance = 'contradicting')::int AS contradicting,
        count(*) FILTER (WHERE e.stance NOT IN ('supporting','contradicting'))::int AS inconclusive
      FROM investigations i
      JOIN LATERAL (SELECT r.id FROM runs r WHERE r.investigation_id = i.id AND r.status IN ('completed','partial') ORDER BY r.run_number DESC LIMIT 1) r ON true
      JOIN evidence_items e ON e.run_id = r.id AND e.included
      WHERE ${w} GROUP BY i.id, i.ref, i.title, i.updated_at ORDER BY i.updated_at DESC LIMIT 12`, p);
    const series = [{ key: 'supporting', label: 'Supporting' }, { key: 'contradicting', label: 'Contradicting' }, { key: 'inconclusive', label: 'Inconclusive' }];
    const data = rows.map((r) => ({ key: r.id, label: r.ref, title: r.title, supporting: r.supporting, contradicting: r.contradicting, inconclusive: r.inconclusive }));
    return { series, data, rows: data.map((d) => ({ Investigation: d.label, Title: d.title, Supporting: d.supporting, Contradicting: d.contradicting, Inconclusive: d.inconclusive })) };
  },

  async source_mix(ctx, f) {
    const p = [];
    const w = scope(ctx, f, p);
    const rows = await many(`SELECT e.source_kind AS k, count(*)::int AS n FROM investigations i
      JOIN LATERAL (SELECT r.id FROM runs r WHERE r.investigation_id = i.id AND r.status IN ('completed','partial') ORDER BY r.run_number DESC LIMIT 1) r ON true
      JOIN evidence_items e ON e.run_id = r.id AND e.included WHERE ${w} GROUP BY 1 ORDER BY 2 DESC`, p);
    const LABEL = { literature: 'Published studies', label: 'Product labels', regulatory: 'Regulatory actions', organisation: 'Your organisation’s documents' };
    const data = rows.map((r) => ({ key: r.k, label: LABEL[r.k] || r.k, value: r.n }));
    return { data, rows: data.map((d) => ({ Source: d.label, Passages: d.value })) };
  },

  async verification(ctx, f) {
    const p = [];
    const w = scope(ctx, f, p);
    const briefs = await many(`SELECT b.verification AS v FROM investigations i
      JOIN LATERAL (SELECT verification FROM briefs b WHERE b.investigation_id = i.id ORDER BY b.version DESC LIMIT 1) b ON true WHERE ${w}`, p);
    const t = briefs.reduce((a, { v }) => {
      a.statements += Number(v?.statements) || 0; a.supported += Number(v?.supported) || 0; a.partly += Number(v?.partly) || 0; a.removed += Number(v?.removed) || 0; return a;
    }, { statements: 0, supported: 0, partly: 0, removed: 0 });
    const runs = await latestRuns(ctx, f, `r.analysis->'reproducibility'->>'status' AS repro`);
    const rep = { verified: 0, mismatch: 0, not_run: 0 };
    for (const r of runs) { if (r.repro === 'verified') rep.verified++; else if (r.repro === 'mismatch') rep.mismatch++; else if (r.repro !== 'nothing_to_check') rep.not_run++; }
    const statements = [
      { key: 'supported', label: 'Confirmed against the source', value: t.supported },
      { key: 'partly', label: 'Partly confirmed (flagged to reviewer)', value: t.partly },
      { key: 'removed', label: 'Removed as unsupported', value: t.removed },
    ];
    const reproduction = [
      { key: 'verified', label: 'Figures matched exactly', value: rep.verified },
      { key: 'mismatch', label: 'Figures did not match', value: rep.mismatch, tone: rep.mismatch ? 'danger' : null },
      { key: 'not_run', label: 'Not re-calculated', value: rep.not_run },
    ];
    const kept = t.supported + t.partly;
    return {
      briefs: briefs.length, statements, reproduction,
      confirmedPct: kept ? Math.round((t.supported / kept) * 100) : null,
      rows: [...statements.map((s) => ({ Check: 'Statements', Outcome: s.label, Count: s.value })), ...reproduction.map((s) => ({ Check: 'Independent re-calculation (latest runs)', Outcome: s.label, Count: s.value }))],
    };
  },

  async top_medicines(ctx, f) {
    const p = [];
    const rows = await many(`SELECT COALESCE(d->>'display', initcap(d->>'name')) AS label, count(*)::int AS n FROM investigations i, jsonb_array_elements(COALESCE(i.plan->'drugs','[]'::jsonb)) d
      WHERE ${scope(ctx, f, p)} GROUP BY 1 ORDER BY n DESC, 1 LIMIT 10`, p);
    const data = rows.map((r) => ({ key: r.label, label: r.label, value: r.n }));
    return { data, rows: data.map((d) => ({ Medicine: d.label, Investigations: d.value })) };
  },

  async top_reactions(ctx, f) {
    const p = [];
    const rows = await many(`SELECT lower(e->>'phrase') AS label, count(*)::int AS n FROM investigations i, jsonb_array_elements(COALESCE(i.plan->'events','[]'::jsonb)) e
      WHERE ${scope(ctx, f, p)} AND COALESCE(e->>'phrase','') <> '' GROUP BY 1 ORDER BY n DESC, 1 LIMIT 10`, p);
    const data = rows.map((r) => ({ key: r.label, label: r.label.charAt(0).toUpperCase() + r.label.slice(1), value: r.n }));
    return { data, rows: data.map((d) => ({ Reaction: d.label, Investigations: d.value })) };
  },

  async run_outcomes(ctx, f) {
    const { unit, keys } = buckets(f);
    const p = [];
    const w = scope(ctx, f, p);
    const [from, to] = range(p, f);
    const runs = await many(`SELECT to_char(date_trunc('${unit}', r.started_at), 'YYYY-MM-DD') AS k, r.status, r.trigger,
        EXTRACT(EPOCH FROM (r.finished_at - r.started_at))::float AS secs
      FROM runs r JOIN investigations i ON i.id = r.investigation_id WHERE ${w} AND r.started_at >= ${from} AND r.started_at < ${to}`, p);
    const series = [{ key: 'completed', label: 'Completed' }, { key: 'partial', label: 'Some sources missing' }, { key: 'failed', label: 'Failed' }, { key: 'cancelled', label: 'Stopped' }];
    const data = keys.map((k) => {
      const row = { period: k };
      for (const s of series) row[s.key] = runs.filter((r) => r.k === k && r.status === s.key).length;
      return row;
    });
    const secs = runs.filter((r) => r.secs != null && r.trigger !== 'watch' && ['completed', 'partial'].includes(r.status)).map((r) => r.secs);
    const done = runs.filter((r) => r.status !== 'running');
    return {
      unit, series, data,
      summary: { runs: runs.length, medianMinutes: r1(median(secs) / 60), successPct: done.length ? Math.round((done.filter((r) => r.status === 'completed' || r.status === 'partial').length / done.length) * 100) : null },
      rows: data.map((d) => ({ [unit === 'week' ? 'Week starting' : 'Month']: d.period, ...Object.fromEntries(series.map((s) => [s.label, d[s.key]])) })),
    };
  },

  async review_turnaround(ctx, f) {
    const p = [];
    const w = scope(ctx, f, p);
    const [from, to] = range(p, f);
    // Each decision paired with the most recent submission before it.
    const decisions = await many(`SELECT d.action, d.created_at,
        (SELECT max(s.created_at) FROM review_actions s WHERE s.investigation_id = d.investigation_id AND s.action = 'submitted' AND s.created_at <= d.created_at) AS submitted_at
      FROM review_actions d JOIN investigations i ON i.id = d.investigation_id
      WHERE ${w} AND d.action IN ('approved','changes_requested','returned','rejected') AND d.created_at >= ${from} AND d.created_at < ${to}`, p);
    const days = decisions.filter((d) => d.submitted_at).map((d) => (new Date(d.created_at) - new Date(d.submitted_at)) / 864e5);
    const BANDS = [['Under 1 day', 0, 1], ['1–3 days', 1, 3], ['3–7 days', 3, 7], ['7–14 days', 7, 14], ['Over 14 days', 14, Infinity]];
    const histogram = BANDS.map(([label, lo, hi]) => ({ key: label, label, value: days.filter((x) => x >= lo && x < hi).length }));
    const outcomes = Object.entries(DECISION_LABEL).map(([k, label]) => ({ key: k, label, value: decisions.filter((d) => d.action === k).length }));
    const p2 = [];
    const waiting = await many(`SELECT EXTRACT(EPOCH FROM (now() - COALESCE((SELECT max(s.created_at) FROM review_actions s WHERE s.investigation_id = i.id AND s.action = 'submitted'), i.updated_at)))::float / 86400 AS d
      FROM investigations i WHERE ${scope(ctx, f, p2)} AND i.status = 'pending_review'`, p2);
    const queue = BANDS.map(([label, lo, hi]) => ({ key: label, label, value: waiting.filter((x) => x.d >= lo && x.d < hi).length }));
    return {
      summary: { decisions: decisions.length, medianDays: r1(median(days)), p90Days: r1(pct(days, 90)), waiting: waiting.length, oldestWaitingDays: waiting.length ? r1(Math.max(...waiting.map((x) => x.d))) : null },
      histogram, outcomes, queue,
      rows: [...histogram.map((h) => ({ Measure: 'Decision time', Band: h.label, Count: h.value })), ...outcomes.map((o) => ({ Measure: 'Decision', Band: o.label, Count: o.value })), ...queue.map((q) => ({ Measure: 'Waiting now', Band: q.label, Count: q.value }))],
    };
  },

  async workload(ctx, f) {
    const p = [];
    const rows = await many(`SELECT u.id, u.name, i.status, count(*)::int AS n FROM investigations i JOIN users u ON u.id = i.owner_id
      WHERE ${scope(ctx, f, p)} AND i.status = ANY($${p.push(OPEN)}::text[]) GROUP BY 1, 2, 3`, p);
    const people = new Map();
    for (const r of rows) {
      if (!people.has(r.id)) people.set(r.id, { key: r.id, label: r.name, ...Object.fromEntries(OPEN.map((s) => [s, 0])) });
      people.get(r.id)[r.status] = r.n;
    }
    const data = [...people.values()].map((d) => ({ ...d, total: OPEN.reduce((n, s) => n + d[s], 0) })).sort((a, b) => b.total - a.total).slice(0, 15);
    const series = OPEN.map((k) => ({ key: k, label: STATUS_LABEL[k] }));
    return { series, data, rows: data.map((d) => ({ Owner: d.label, ...Object.fromEntries(series.map((s) => [s.label, d[s.key]])), Total: d.total })) };
  },

  async audit_activity(ctx, f) {
    const { unit, keys } = buckets(f);
    const rows = await many(`SELECT to_char(date_trunc('${unit}', created_at), 'YYYY-MM-DD') AS k, split_part(action, '.', 1) AS kind, count(*)::int AS n
      FROM audit_events WHERE org_id = $1 AND created_at >= $2::date AND created_at < ($3::date + 1) GROUP BY 1, 2`, [ctx.orgId, f.from, f.to]);
    const GROUP = { investigation: 'investigations', run: 'investigations', brief: 'investigations', plan: 'investigations', template: 'investigations',
      review: 'reviews', comment: 'reviews', data: 'data', dataset: 'data', document: 'data', attachment: 'data', retention: 'data',
      export: 'exports', report: 'exports', audit: 'exports',
      user: 'access', member: 'access', members: 'access', role: 'access', invitation: 'access', team: 'access', auth: 'access', org: 'access', organisation: 'access', platform: 'access',
      agent: 'agents', agent_token: 'agents' };
    const series = [{ key: 'investigations', label: 'Investigations' }, { key: 'reviews', label: 'Reviews and comments' }, { key: 'data', label: 'Data' }, { key: 'exports', label: 'Reports, downloads and log checks' }, { key: 'access', label: 'Sign-ins, people and access' }, { key: 'agents', label: 'Agent access' }, { key: 'other', label: 'Other' }];
    const data = keys.map((k) => {
      const row = { period: k, ...Object.fromEntries(series.map((s) => [s.key, 0])) };
      for (const r of rows.filter((x) => x.k === k)) row[GROUP[r.kind] || 'other'] += r.n;
      return row;
    });
    const used = series.filter((s) => data.some((d) => d[s.key] > 0));
    return { unit, series: used.length ? used : series.slice(0, 1), data, rows: data.map((d) => ({ [unit === 'week' ? 'Week starting' : 'Month']: d.period, ...Object.fromEntries(series.map((s) => [s.label, d[s.key]])) })) };
  },

  async usage_cost(ctx, f) {
    const rows = await many(`SELECT to_char(date_trunc('month', started_at), 'YYYY-MM-DD') AS k, count(*)::int AS runs,
        COALESCE(sum((usage->>'estimatedUsd')::float), 0) AS usd, COALESCE(sum((usage->>'calls')::int), 0)::int AS calls
      FROM runs WHERE org_id = $1 AND started_at >= date_trunc('month', $2::date) AND started_at < ($3::date + 1) GROUP BY 1 ORDER BY 1`, [ctx.orgId, f.from, f.to]);
    const data = rows.map((r) => ({ period: r.k, runs: r.runs, usd: Math.round(Number(r.usd) * 100) / 100, calls: r.calls }));
    const total = data.reduce((a, d) => ({ runs: a.runs + d.runs, usd: a.usd + d.usd, calls: a.calls + d.calls }), { runs: 0, usd: 0, calls: 0 });
    total.usd = Math.round(total.usd * 100) / 100;
    return { data, total, rows: data.map((d) => ({ Month: d.period, Runs: d.runs, 'Language-model requests': d.calls, 'Estimated cost (USD)': d.usd })) };
  },
};

/** Compute the requested widgets for this person. Widgets they may not see come back as `locked`. */
export async function runReport(ctx, widgetIds, rawFilters) {
  const filters = normaliseFilters(rawFilters);
  const ids = [...new Set((widgetIds || []).filter((id) => BY_ID.has(id)))].slice(0, 20);
  const results = {};
  for (const id of ids) {
    if (!widgetAllowed(ctx, id)) { results[id] = { locked: true }; continue; }
    try { results[id] = await COMPUTE[id](ctx, filters); } catch (err) {
      console.error(`report widget ${id} failed:`, err.message);
      results[id] = { error: 'This part of the report could not be calculated.' };
    }
  }
  return { filters, generatedAt: new Date().toISOString(), results };
}

/** One CSV with a section per widget. */
export function toCsv(name, report) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // stop spreadsheet formula injection
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [[name], [`Generated ${report.generatedAt}`], [`Period ${report.filters.from} to ${report.filters.to}`], []];
  for (const [id, res] of Object.entries(report.results)) {
    const w = BY_ID.get(id);
    lines.push([w.title]);
    if (res.locked) lines.push(['Not available for your role']);
    else if (res.error) lines.push([res.error]);
    else if (res.rows?.length) {
      const cols = Object.keys(res.rows[0]);
      lines.push(cols, ...res.rows.map((r) => cols.map((c) => r[c])));
    } else lines.push(['No data']);
    lines.push([]);
  }
  return lines.map((l) => l.map(cell).join(',')).join('\r\n');
}

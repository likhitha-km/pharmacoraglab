/**
 * Usage, by role.
 * - Everyone: their own usage (investigations, runs, follow-up questions, language-model
 *   requests and estimated cost, downloads, agent tokens).
 * - `usage.view` (organisation admin, safety lead): the organisation in detail, by month,
 *   person, investigation, model and agent access.
 * Estimated costs come from published per-token prices and are indicative.
 */
import ExcelJS from 'exceljs';
import { many, one } from '../db/index.js';
import { has } from '../permissions/index.js';

export const DOWNLOAD_ACTIONS = ['report.downloaded', 'report.export', 'audit.exported', 'usage.exported'];
// Four decimals: a run often costs a fraction of a cent, which two decimals would hide.
const r2 = (x) => Math.round((Number(x) || 0) * 1e4) / 1e4;
const STATUS = { draft: 'Draft', in_progress: 'In progress', changes_requested: 'Changes requested', pending_review: 'Waiting for review', reviewed: 'Signed off', archived: 'Archived' };

/** Start of the window: the first day of the month, `months - 1` months ago (UTC). */
function windowStart(months) {
  const d = new Date(); d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); d.setUTCMonth(d.getUTCMonth() - (months - 1));
  return d.toISOString().slice(0, 10);
}
function monthKeys(since) {
  const out = []; const d = new Date(`${since}T00:00:00Z`); const now = new Date();
  while (d <= now) { out.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() + 1); }
  return out;
}

async function personal(ctx, since) {
  const p = [ctx.orgId, ctx.user.id, since];
  const runs = await one(`SELECT count(*)::int AS runs, count(*) FILTER (WHERE status IN ('completed','partial'))::int AS finished,
      count(*) FILTER (WHERE status = 'failed')::int AS failed, COALESCE(sum((usage->>'calls')::int),0)::int AS calls,
      COALESCE(sum((usage->>'inputTokens')::bigint),0)::bigint AS input, COALESCE(sum((usage->>'outputTokens')::bigint),0)::bigint AS output,
      COALESCE(sum((usage->>'estimatedUsd')::float),0) AS usd
    FROM runs WHERE org_id=$1 AND started_by=$2 AND trigger <> 'watch' AND started_at >= $3::date`, p);
  const checks = await one(`SELECT count(*)::int AS n, COALESCE(sum((r.usage->>'estimatedUsd')::float),0) AS usd FROM runs r JOIN investigations i ON i.id=r.investigation_id
    WHERE r.org_id=$1 AND i.owner_id=$2 AND r.trigger='watch' AND r.started_at >= $3::date`, p);
  const fu = await one(`SELECT count(*)::int AS n, COALESCE(sum((usage->>'estimatedUsd')::float),0) AS usd, COALESCE(sum((usage->>'calls')::int),0)::int AS calls
    FROM followups WHERE org_id=$1 AND asked_by=$2 AND created_at >= $3::date`, p);
  const inv = await many(`SELECT status, count(*)::int AS n FROM investigations WHERE org_id=$1 AND owner_id=$2 GROUP BY 1`, [ctx.orgId, ctx.user.id]);
  const created = await one(`SELECT count(*)::int AS n FROM investigations WHERE org_id=$1 AND owner_id=$2 AND created_at >= $3::date`, p);
  const dl = await one(`SELECT count(*)::int AS n FROM audit_events WHERE org_id=$1 AND actor_id=$2 AND action = ANY($4) AND created_at >= $3::date`, [...p, DOWNLOAD_ACTIONS]);
  const tokens = await one(`SELECT count(*) FILTER (WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()))::int AS active, max(last_used_at) AS last_used
    FROM agent_tokens WHERE org_id=$1 AND user_id=$2`, [ctx.orgId, ctx.user.id]);
  return {
    investigations: { owned: inv.reduce((a, x) => a + x.n, 0), createdInPeriod: created.n, byStatus: inv.map((x) => ({ status: STATUS[x.status] || x.status, count: x.n })) },
    runs: { started: runs.runs, finished: runs.finished, failed: runs.failed, automaticChecks: checks.n },
    followUps: fu.n,
    model: { requests: runs.calls + fu.calls, inputTokens: Number(runs.input), outputTokens: Number(runs.output) },
    estimatedUsd: r2(Number(runs.usd) + Number(fu.usd) + Number(checks.usd)),
    downloads: dl.n,
    agentTokens: { active: tokens.active, lastUsed: tokens.last_used },
  };
}

async function organisation(ctx, since) {
  const org = ctx.orgId;
  const totals = await one(`SELECT
      (SELECT count(*)::int FROM investigations WHERE org_id=$1) AS investigations,
      (SELECT count(*)::int FROM investigations WHERE org_id=$1 AND status NOT IN ('reviewed','archived')) AS open,
      (SELECT count(*)::int FROM investigations WHERE org_id=$1 AND watch_enabled) AS watched,
      (SELECT count(*)::int FROM memberships WHERE org_id=$1 AND status='active') AS members,
      (SELECT count(*)::int FROM teams WHERE org_id=$1) AS teams,
      (SELECT count(*)::int FROM case_records WHERE org_id=$1) AS cases,
      (SELECT count(*)::int FROM case_datasets WHERE org_id=$1) AS datasets,
      (SELECT count(*)::int FROM documents WHERE org_id=$1 AND archived_at IS NULL) AS documents,
      (SELECT count(*)::int FROM report_definitions WHERE org_id=$1) AS saved_reports,
      (SELECT count(*)::int FROM agent_tokens WHERE org_id=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())) AS agent_tokens`, [org]);
  const keys = monthKeys(since);
  const m = (sql, extra = []) => many(sql, [org, since, ...extra]);
  const [runs, fus, created, dls, active, signed] = await Promise.all([
    m(`SELECT to_char(started_at,'YYYY-MM') AS k, count(*)::int AS runs, count(*) FILTER (WHERE trigger='watch')::int AS auto,
        count(*) FILTER (WHERE status='failed')::int AS failed, COALESCE(sum((usage->>'calls')::int),0)::int AS calls,
        COALESCE(sum((usage->>'inputTokens')::bigint),0)::bigint AS input, COALESCE(sum((usage->>'outputTokens')::bigint),0)::bigint AS output,
        COALESCE(sum((usage->>'estimatedUsd')::float),0) AS usd FROM runs WHERE org_id=$1 AND started_at >= $2::date GROUP BY 1`),
    m(`SELECT to_char(created_at,'YYYY-MM') AS k, count(*)::int AS n, COALESCE(sum((usage->>'calls')::int),0)::int AS calls,
        COALESCE(sum((usage->>'estimatedUsd')::float),0) AS usd FROM followups WHERE org_id=$1 AND created_at >= $2::date GROUP BY 1`),
    m(`SELECT to_char(created_at,'YYYY-MM') AS k, count(*)::int AS n FROM investigations WHERE org_id=$1 AND created_at >= $2::date GROUP BY 1`),
    m(`SELECT to_char(created_at,'YYYY-MM') AS k, count(*)::int AS n FROM audit_events WHERE org_id=$1 AND created_at >= $2::date AND action = ANY($3) GROUP BY 1`, [DOWNLOAD_ACTIONS]),
    m(`SELECT to_char(created_at,'YYYY-MM') AS k, count(DISTINCT actor_id)::int AS n FROM audit_events WHERE org_id=$1 AND created_at >= $2::date AND actor_id IS NOT NULL GROUP BY 1`),
    m(`SELECT to_char(created_at,'YYYY-MM') AS k, count(*)::int AS n FROM review_actions WHERE org_id=$1 AND created_at >= $2::date AND action='approved' GROUP BY 1`),
  ]);
  const get = (rows, k) => rows.find((r) => r.k === k) || {};
  const months = keys.map((k) => {
    const r = get(runs, k); const f = get(fus, k);
    return { month: k, investigations: get(created, k).n || 0, runs: r.runs || 0, automaticChecks: r.auto || 0, failedRuns: r.failed || 0, followUps: f.n || 0,
      signedOff: get(signed, k).n || 0, activePeople: get(active, k).n || 0, downloads: get(dls, k).n || 0,
      requests: (r.calls || 0) + (f.calls || 0), inputTokens: Number(r.input || 0), outputTokens: Number(r.output || 0), estimatedUsd: r2(Number(r.usd || 0) + Number(f.usd || 0)) };
  });
  const people = await many(`SELECT u.id, u.name, u.email, ro.name AS role, u.last_login_at,
      (SELECT count(*)::int FROM investigations i WHERE i.org_id=$1 AND i.owner_id=u.id AND i.status NOT IN ('reviewed','archived')) AS open,
      (SELECT count(*)::int FROM investigations i WHERE i.org_id=$1 AND i.owner_id=u.id) AS owned,
      (SELECT count(*)::int FROM runs r WHERE r.org_id=$1 AND r.started_by=u.id AND r.trigger <> 'watch' AND r.started_at >= $2::date) AS runs,
      (SELECT count(*)::int FROM followups f WHERE f.org_id=$1 AND f.asked_by=u.id AND f.created_at >= $2::date) AS followups,
      (SELECT count(*)::int FROM review_actions ra WHERE ra.org_id=$1 AND ra.actor_id=u.id AND ra.action IN ('approved','changes_requested','returned','rejected') AND ra.created_at >= $2::date) AS decisions,
      (SELECT COALESCE(sum((r.usage->>'calls')::int),0)::int FROM runs r WHERE r.org_id=$1 AND r.started_by=u.id AND r.started_at >= $2::date)
        + (SELECT COALESCE(sum((f.usage->>'calls')::int),0)::int FROM followups f WHERE f.org_id=$1 AND f.asked_by=u.id AND f.created_at >= $2::date) AS requests,
      (SELECT COALESCE(sum((r.usage->>'estimatedUsd')::float),0) FROM runs r WHERE r.org_id=$1 AND r.started_by=u.id AND r.started_at >= $2::date)
        + (SELECT COALESCE(sum((f.usage->>'estimatedUsd')::float),0) FROM followups f WHERE f.org_id=$1 AND f.asked_by=u.id AND f.created_at >= $2::date) AS usd,
      (SELECT count(*)::int FROM audit_events a WHERE a.org_id=$1 AND a.actor_id=u.id AND a.action = ANY($3) AND a.created_at >= $2::date) AS downloads
    FROM memberships mb JOIN users u ON u.id=mb.user_id JOIN roles ro ON ro.id=mb.role_id WHERE mb.org_id=$1 AND mb.status='active' ORDER BY u.name`, [org, since, DOWNLOAD_ACTIONS]);
  const investigations = await many(`SELECT i.id, i.ref, i.title, u.name AS owner, count(r.id)::int AS runs, count(r.id) FILTER (WHERE r.trigger='watch')::int AS auto,
      COALESCE(sum((r.usage->>'calls')::int),0)::int AS requests, COALESCE(sum((r.usage->>'estimatedUsd')::float),0) AS usd
    FROM investigations i JOIN users u ON u.id=i.owner_id JOIN runs r ON r.investigation_id=i.id AND r.started_at >= $2::date
    WHERE i.org_id=$1 GROUP BY i.id, u.name ORDER BY usd DESC, runs DESC LIMIT 15`, [org, since]);
  const models = await many(`SELECT k AS model, sum(v::int)::int AS requests FROM (
      SELECT (jsonb_each_text(COALESCE(usage->'models','{}'::jsonb))).* FROM runs WHERE org_id=$1 AND started_at >= $2::date
      UNION ALL SELECT (jsonb_each_text(COALESCE(usage->'models','{}'::jsonb))).* FROM followups WHERE org_id=$1 AND created_at >= $2::date) x(k, v)
    GROUP BY 1 ORDER BY 2 DESC`, [org, since]);
  const agents = await many(`SELECT t.name, t.prefix, t.scopes, u.name AS owner, t.created_at, t.last_used_at, t.expires_at,
      (t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > now())) AS active,
      (SELECT count(*)::int FROM audit_events a WHERE a.org_id=$1 AND a.details->>'agentToken' = t.id::text AND a.created_at >= $2::date) AS actions
    FROM agent_tokens t JOIN users u ON u.id=t.user_id WHERE t.org_id=$1 ORDER BY t.created_at DESC LIMIT 50`, [org, since]);
  const sum = (k) => months.reduce((a, x) => a + x[k], 0);
  return {
    totals: { ...totals, runs: sum('runs'), automaticChecks: sum('automaticChecks'), followUps: sum('followUps'), requests: sum('requests'),
      inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens'), estimatedUsd: r2(sum('estimatedUsd')), downloads: sum('downloads'),
      costPerRun: sum('runs') ? r2(sum('estimatedUsd') / sum('runs')) : null },
    months,
    people: people.map((x) => ({ name: x.name, email: x.email, role: x.role, lastSignIn: x.last_login_at, openInvestigations: x.open, investigations: x.owned,
      runs: x.runs, followUps: x.followups, reviewDecisions: x.decisions, requests: x.requests, estimatedUsd: r2(x.usd), downloads: x.downloads })),
    investigations: investigations.map((x) => ({ id: x.id, ref: x.ref, title: x.title, owner: x.owner, runs: x.runs, automaticChecks: x.auto, requests: x.requests, estimatedUsd: r2(x.usd) })),
    models,
    agents: agents.map((x) => ({ name: x.name, prefix: x.prefix, scopes: x.scopes, owner: x.owner, active: x.active, createdAt: x.created_at, lastUsed: x.last_used_at, expires: x.expires_at, actions: x.actions })),
  };
}

export async function usageFor(ctx, { months = 6 } = {}) {
  const n = [3, 6, 12].includes(Number(months)) ? Number(months) : 6;
  const since = windowStart(n);
  const full = has(ctx, 'usage.view');
  return { scope: full ? 'organisation' : 'personal', months: n, since, generatedAt: new Date().toISOString(),
    mine: await personal(ctx, since), ...(full ? { organisation: await organisation(ctx, since) } : {}) };
}

/** Excel workbook: a summary sheet, your own usage, and (for usage.view) the organisation in detail. */
export async function usageWorkbook(ctx, u) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PharmacoRAG'; wb.created = new Date(u.generatedAt);
  const head = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE228' } };
  const sheet = (name, rows, money = []) => {
    const ws = wb.addWorksheet(name);
    if (!rows.length) { ws.addRow(['Nothing in this period.']); return; }
    const cols = Object.keys(rows[0]);
    const h = ws.addRow(cols); h.eachCell((c) => { c.font = { bold: true }; c.fill = head; });
    for (const r of rows) ws.addRow(cols.map((c) => (r[c] instanceof Date ? r[c] : r[c] ?? null)));
    cols.forEach((c, i) => {
      ws.getColumn(i + 1).width = Math.min(50, Math.max(12, c.length + 2, ...rows.map((r) => String(r[c] ?? '').length + 2)));
      if (money.includes(c)) ws.getColumn(i + 1).numFmt = '$#,##0.00##';
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1 + rows.length, column: cols.length } };
  };
  const about = wb.addWorksheet('About');
  about.columns = [{ width: 28 }, { width: 70 }];
  about.addRow(['PharmacoRAG usage']).font = { bold: true, size: 16 };
  for (const row of [
    ['Organisation', ctx.membership?.org_name || ''], ['Prepared for', `${ctx.user.name} (${ctx.membership?.role_name || ''})`],
    ['Period', `${u.since} to ${u.generatedAt.slice(0, 10)} (${u.months} months)`], ['Generated', `${u.generatedAt.slice(0, 16).replace('T', ' ')} UTC`],
    ['Scope', u.scope === 'organisation' ? 'The whole organisation' : 'Your own usage only'],
    ['Note', 'Estimated costs use published per-token prices of the language-model service and are indicative. Figures are never calculated by the language model.'],
  ]) { const r = about.addRow(row); r.getCell(1).font = { bold: true }; r.getCell(2).alignment = { wrapText: true }; }
  const me = u.mine;
  sheet('Your usage', [
    { Measure: 'Investigations you own', Value: me.investigations.owned }, { Measure: 'Investigations you opened in the period', Value: me.investigations.createdInPeriod },
    { Measure: 'Runs you started', Value: me.runs.started }, { Measure: 'Runs finished', Value: me.runs.finished }, { Measure: 'Runs failed', Value: me.runs.failed },
    { Measure: 'Automatic re-checks of your investigations', Value: me.runs.automaticChecks }, { Measure: 'Follow-up questions', Value: me.followUps },
    { Measure: 'Language-model requests', Value: me.model.requests }, { Measure: 'Estimated cost (USD)', Value: me.estimatedUsd },
    { Measure: 'Downloads', Value: me.downloads }, { Measure: 'Active agent tokens', Value: me.agentTokens.active },
  ]);
  const o = u.organisation;
  if (o) {
    sheet('By month', o.months.map((x) => ({ Month: x.month, 'Investigations opened': x.investigations, Runs: x.runs, 'Automatic re-checks': x.automaticChecks, 'Failed runs': x.failedRuns,
      'Follow-up questions': x.followUps, 'Signed off': x.signedOff, 'Active people': x.activePeople, Downloads: x.downloads, 'Model requests': x.requests,
      'Input tokens': x.inputTokens, 'Output tokens': x.outputTokens, 'Estimated cost (USD)': x.estimatedUsd })), ['Estimated cost (USD)']);
    sheet('By person', o.people.map((x) => ({ Name: x.name, Email: x.email, Role: x.role, 'Last sign-in': x.lastSignIn ? new Date(x.lastSignIn) : null, 'Open investigations': x.openInvestigations,
      'Investigations owned': x.investigations, Runs: x.runs, 'Follow-up questions': x.followUps, 'Review decisions': x.reviewDecisions, 'Model requests': x.requests,
      'Estimated cost (USD)': x.estimatedUsd, Downloads: x.downloads })), ['Estimated cost (USD)']);
    sheet('By investigation', o.investigations.map((x) => ({ Investigation: x.ref, Title: x.title, Owner: x.owner, Runs: x.runs, 'Automatic re-checks': x.automaticChecks,
      'Model requests': x.requests, 'Estimated cost (USD)': x.estimatedUsd })), ['Estimated cost (USD)']);
    sheet('By model', o.models.map((x) => ({ Model: x.model, Requests: x.requests })));
    sheet('Agent access', o.agents.map((x) => ({ Token: x.name, Prefix: x.prefix, Owner: x.owner, Scopes: (x.scopes || []).join(', '), Active: x.active ? 'Yes' : 'No',
      Created: x.createdAt ? new Date(x.createdAt) : null, 'Last used': x.lastUsed ? new Date(x.lastUsed) : null, 'Actions in period': x.actions })));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** CSV: one block per table. */
export function usageCsv(u) {
  const cell = (v) => { const s = v == null ? '' : String(v); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  const lines = [['PharmacoRAG usage'], ['Period', `${u.since} to ${u.generatedAt.slice(0, 10)}`], ['Scope', u.scope === 'organisation' ? 'Organisation' : 'Your own usage'], []];
  const block = (title, rows) => { lines.push([title]); if (rows.length) { const c = Object.keys(rows[0]); lines.push(c, ...rows.map((r) => c.map((k) => r[k]))); } else lines.push(['Nothing in this period']); lines.push([]); };
  const me = u.mine;
  block('Your usage', [{ 'Runs started': me.runs.started, 'Automatic re-checks': me.runs.automaticChecks, 'Follow-up questions': me.followUps, 'Model requests': me.model.requests, 'Estimated cost (USD)': me.estimatedUsd, Downloads: me.downloads }]);
  if (u.organisation) {
    const o = u.organisation;
    block('By month', o.months);
    block('By person', o.people.map(({ lastSignIn, ...x }) => ({ ...x, lastSignIn: lastSignIn ? new Date(lastSignIn).toISOString() : '' })));
    block('By investigation', o.investigations.map(({ id, ...x }) => x));
    block('By model', o.models);
  }
  lines.push(['Estimated costs are indicative.']);
  return Buffer.from(`﻿${lines.map((l) => l.map(cell).join(',')).join('\r\n')}`);
}

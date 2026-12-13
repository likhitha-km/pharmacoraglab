// Customisable reports: every widget computes, roles gate organisation-wide widgets,
// organisations stay isolated, saved reports follow ownership rules. No network needed.
process.env.LOCAL_SEARCH_MODEL = 'off';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initDb, q, one, closeDb } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp } from '../src/server.js';
import { hashPassword } from '../src/auth/session.js';
import { WIDGETS, toCsv, normaliseFilters } from '../src/reports/insights.js';

let server; let root;
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'PharmacoRAG' };
const A = {}; const B = {}; const V = {}; const R = {};
const ALL = WIDGETS.map((w) => w.id);

async function api(jar, method, path, body) {
  const res = await fetch(`${root}/api${path}`, { method, headers: { ...H, ...(jar.cookie ? { Cookie: jar.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  if (set) jar.cookie = set.split(';')[0];
  const text = await res.text();
  let parsed = null; try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed, headers: res.headers };
}
async function member(orgId, email, roleKey, jar) {
  const u = await one(`INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING id`, [email, email.split('@')[0], await hashPassword('Password123')]);
  await q(`INSERT INTO memberships (org_id, user_id, role_id) VALUES ($1,$2,(SELECT id FROM roles WHERE org_id IS NULL AND key=$3))`, [orgId, u.id, roleKey]);
  await api(jar, 'POST', '/auth/login', { email, password: 'Password123' });
  return u.id;
}

before(async () => {
  await initDb({ memory: true });
  await migrate();
  server = buildApp().listen(0);
  root = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await api(A, 'POST', '/auth/signup', { name: 'Admin A', email: 'a@example.com', password: 'Password123', organisation: 'Org A' })).status, 201);
  assert.equal((await api(B, 'POST', '/auth/signup', { name: 'Admin B', email: 'b@example.com', password: 'Password123', organisation: 'Org B' })).status, 201);
  const orgA = (await one(`SELECT id FROM organisations WHERE name='Org A'`)).id;
  const ua = (await one(`SELECT id FROM users WHERE email='a@example.com'`)).id;
  await member(orgA, 'viewer@example.com', 'viewer', V);
  await member(orgA, 'reviewer@example.com', 'medical_reviewer', R);

  const plan = { summary: 'x', drugs: [{ name: 'carbamazepine', display: 'Carbamazepine' }], events: [{ phrase: 'severe skin reactions' }] };
  const inv = (await one(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan, status, priority, visibility, due_date)
    VALUES ($1,'INV-2026-0001','Carbamazepine and skin','Is x associated with y?',$2,$3,'pending_review','high','organisation', current_date - 2) RETURNING id`, [orgA, ua, JSON.stringify(plan)])).id;
  await q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role) VALUES ($1,$2,$3,'owner')`, [inv, ua, orgA]);
  const analysis = { screening: { primary: { valid: true, a: 88, ror: 10.69, rorLow: 8.47, rorHigh: 13.48, prr: 9.33, chi2: 700.1 } }, reproducibility: { status: 'verified' } };
  const run = (await one(`INSERT INTO runs (org_id, investigation_id, run_number, plan, plan_version, status, analysis, usage, started_at, finished_at)
    VALUES ($1,$2,1,$3,1,'completed',$4,'{"estimatedUsd":0.04,"calls":12}', now() - interval '5 minutes', now()) RETURNING id`, [orgA, inv, JSON.stringify(plan), JSON.stringify(analysis)])).id;
  for (const [ref, stance, kind] of [['E1', 'supporting', 'literature'], ['E2', 'supporting', 'label'], ['E3', 'contradicting', 'literature'], ['E4', 'inconclusive', 'regulatory']]) {
    await q(`INSERT INTO evidence_items (org_id, investigation_id, run_id, ref, source_kind, source_name, title, passage, stance) VALUES ($1,$2,$3,$4,$5,'src','t','p',$6)`, [orgA, inv, run, ref, kind, stance]);
  }
  await q(`INSERT INTO briefs (org_id, investigation_id, run_id, version, origin, content, verification) VALUES ($1,$2,$3,1,'run',$4,$5)`,
    [orgA, inv, run, JSON.stringify({ assessment: { strength: 'moderate' } }), JSON.stringify({ statements: 14, supported: 13, partly: 1, removed: 6 })]);
  await q(`INSERT INTO review_actions (org_id, investigation_id, action, actor_id, created_at) VALUES ($1,$2,'submitted',$3, now() - interval '3 days'), ($1,$2,'changes_requested',$3, now() - interval '1 day'), ($1,$2,'submitted',$3, now() - interval '12 hours')`, [orgA, inv, ua]);
  // A private investigation the viewer cannot see.
  await q(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan, status) VALUES ($1,'INV-2026-0002','Private draft','q?',$2,'{"summary":"y"}','draft')`, [orgA, ua]);
});
after(async () => { server.close(); await closeDb(); });

test('catalogue suggests a preset for the role and marks locked widgets', async () => {
  const admin = (await api(A, 'GET', '/reports/catalog')).body;
  assert.equal(admin.suggested, 'admin');
  assert.ok(admin.widgets.find((w) => w.id === 'usage_cost').available);
  const viewer = (await api(V, 'GET', '/reports/catalog')).body;
  assert.equal(viewer.suggested, 'overview');
  for (const id of ['audit_activity', 'usage_cost', 'workload', 'review_turnaround']) assert.equal(viewer.widgets.find((w) => w.id === id).available, false, id);
  const reviewer = (await api(R, 'GET', '/reports/catalog')).body;
  assert.equal(reviewer.suggested, 'reviewer');
  assert.ok(reviewer.presets.find((p) => p.id === 'reviewer').widgets.includes('review_turnaround'));
});

test('every widget computes for an admin with real figures', async () => {
  const r = await api(A, 'POST', '/reports/run', { widgets: ALL, filters: {} });
  assert.equal(r.status, 200);
  for (const id of ALL) assert.ok(!r.body.results[id].error && !r.body.results[id].locked, `${id}: ${JSON.stringify(r.body.results[id])}`);
  const res = r.body.results;
  const fig = Object.fromEntries(res.kpis.figures.map((f) => [f.key, f.value]));
  assert.equal(fig.open, 2); assert.equal(fig.waiting, 1); assert.equal(fig.overdue, 1);
  assert.equal(res.signal_strength.data.length, 1);
  assert.deepEqual([res.signal_strength.data[0].ror, res.signal_strength.data[0].evans, res.signal_strength.data[0].reproduced], [10.69, true, 'verified']);
  assert.deepEqual(res.evidence_balance.data[0], { key: res.evidence_balance.data[0].key, label: 'INV-2026-0001', title: 'Carbamazepine and skin', supporting: 2, contradicting: 1, inconclusive: 1 });
  assert.equal(res.verification.statements.find((s) => s.key === 'removed').value, 6);
  assert.equal(res.verification.reproduction.find((s) => s.key === 'verified').value, 1);
  assert.equal(res.review_turnaround.summary.decisions, 1);
  assert.equal(res.review_turnaround.summary.medianDays, 2);
  assert.equal(res.review_turnaround.summary.waiting, 1);
  assert.equal(res.assessment_mix.data.find((d) => d.key === 'moderate').value, 1);
  assert.equal(res.top_medicines.data[0].label, 'Carbamazepine');
  assert.equal(res.usage_cost.total.runs, 1);
  assert.equal(res.workload.data[0].total, 2);
});

test('a viewer sees only what is shared with them, and organisation-wide widgets are locked', async () => {
  const r = (await api(V, 'POST', '/reports/run', { widgets: ['kpis', 'status_mix', 'audit_activity', 'usage_cost'], filters: {} })).body.results;
  assert.equal(r.kpis.figures.find((f) => f.key === 'open').value, 1); // the private draft is not counted
  assert.equal(r.audit_activity.locked, true);
  assert.equal(r.usage_cost.locked, true);
});

test('another organisation sees none of these figures', async () => {
  const r = (await api(B, 'POST', '/reports/run', { widgets: ['kpis', 'signal_strength', 'usage_cost', 'audit_activity'], filters: {} })).body.results;
  assert.equal(r.kpis.figures.find((f) => f.key === 'open').value, 0);
  assert.equal(r.signal_strength.data.length, 0);
  assert.equal(r.usage_cost.total.runs, 0);
  assert.ok(!JSON.stringify(r).includes('Carbamazepine'));
});

test('filters narrow the report', async () => {
  const none = (await api(A, 'POST', '/reports/run', { widgets: ['kpis'], filters: { medicine: 'metformin' } })).body.results;
  assert.equal(none.kpis.figures.find((f) => f.key === 'open').value, 0);
  const low = (await api(A, 'POST', '/reports/run', { widgets: ['kpis'], filters: { priority: ['low'] } })).body.results;
  assert.equal(low.kpis.figures.find((f) => f.key === 'open').value, 0);
  const f = normaliseFilters({ from: '2026-12-31', to: '2026-01-01', priority: ['high', 'bogus'] });
  assert.deepEqual([f.from, f.to, f.priority], ['2026-01-01', '2026-12-31', ['high']]);
});

test('saved reports: private by default, shared on request, only the owner edits', async () => {
  const bad = await api(A, 'POST', '/reports/saved', { name: 'x', widgets: ['nope'] });
  assert.equal(bad.status, 400);
  const mine = await api(A, 'POST', '/reports/saved', { name: 'Weekly safety', widgets: ['kpis', 'signal_strength'], filters: { priority: ['high'] } });
  assert.equal(mine.status, 201);
  assert.equal((await api(V, 'GET', '/reports/saved')).body.length, 0);
  const shared = await api(A, 'PATCH', `/reports/saved/${mine.body.id}`, { name: 'Weekly safety', widgets: ['kpis', 'signal_strength', 'usage_cost'], shared: true });
  assert.equal(shared.status, 200);
  const seen = (await api(V, 'GET', '/reports/saved')).body;
  assert.equal(seen.length, 1);
  assert.equal(seen[0].canEdit, false);
  assert.equal((await api(V, 'PATCH', `/reports/saved/${mine.body.id}`, { name: 'Hijack', widgets: ['kpis'] })).status, 403);
  assert.equal((await api(V, 'DELETE', `/reports/saved/${mine.body.id}`)).status, 403);
  assert.equal((await api(B, 'GET', '/reports/saved')).body.length, 0);
  assert.equal((await api(B, 'DELETE', `/reports/saved/${mine.body.id}`)).status, 404);
  const logged = await one(`SELECT count(*)::int AS n FROM audit_events WHERE action IN ('report.saved','report.updated')`);
  assert.equal(logged.n, 2);
  assert.equal((await api(A, 'DELETE', `/reports/saved/${mine.body.id}`)).status, 200);
});

test('CSV download needs the download permission, is logged, and neutralises formulas', async () => {
  const qs = `?widgets=kpis,signal_strength&name=Weekly&filters=${encodeURIComponent(JSON.stringify({ priority: ['high'] }))}`;
  assert.equal((await api(V, 'GET', `/reports/export${qs}`)).status, 403);
  const r = await api(R, 'GET', `/reports/export${qs}`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.match(r.body, /Signal strength across investigations/);
  assert.match(r.body, /10\.69/);
  assert.equal((await one(`SELECT count(*)::int AS n FROM audit_events WHERE action='report.export'`)).n, 1);
  const csv = toCsv('t', { generatedAt: 'now', filters: { from: 'a', to: 'b' }, results: { top_medicines: { rows: [{ Medicine: '=HYPERLINK("x")', Investigations: 1 }] } } });
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
});

// ─── Customisable downloads ─────────────────────────────────────────────────
async function raw(jar, path) {
  const res = await fetch(`${root}/api${path}`, { headers: { ...H, Cookie: jar.cookie } });
  return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
}
async function pdfText(buf) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true });
  return text;
}
const sha = async (buf) => (await import('node:crypto')).createHash('sha256').update(buf).digest('hex');
const dl = (o) => `/reports/export?${new URLSearchParams({ name: 'Board pack', filters: JSON.stringify({ period: 365 }), ...o })}`;

test('reports download as PDF with charts, Excel with a sheet per section, and JSON, in the chosen order', async () => {
  const widgets = 'signal_strength,kpis,status_mix,evidence_balance,usage_cost';
  const p = await raw(A, dl({ widgets, format: 'pdf', orientation: 'landscape' }));
  assert.equal(p.status, 200);
  assert.match(p.headers.get('content-type'), /application\/pdf/);
  assert.equal(p.buf.subarray(0, 4).toString(), '%PDF');
  assert.equal(p.headers.get('x-content-sha256'), await sha(p.buf)); // fingerprint matches `shasum -a 256`
  const text = await pdfText(p.buf);
  for (const s of ['Board pack', 'Signal strength across investigations', 'Headline figures', 'Prepared for', 'do not show that a medicine causes']) assert.ok(text.includes(s), s);
  assert.ok(text.indexOf('1. Signal strength') < text.indexOf('2. Headline figures'), 'sections follow the chosen order');
  assert.match(text, /10\.69/);

  const x = await raw(A, dl({ widgets, format: 'xlsx' }));
  assert.equal(x.status, 200);
  assert.equal(x.buf.subarray(0, 2).toString(), 'PK');
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['About this report', 'Signal strength across inves', 'Headline figures', 'Investigations by status', 'Evidence for and against', 'Runs and estimated cost']);
  const sig = wb.getWorksheet('Signal strength across inves');
  const header = sig.getRow(5).values.slice(1);
  assert.equal(header[3], 'ROR');
  assert.equal(sig.getRow(6).getCell(4).value, 10.69); // numbers stay numbers

  const j = await raw(A, dl({ widgets: 'kpis,usage_cost', format: 'json', include: 'tables' }));
  const body = JSON.parse(j.buf.toString());
  assert.deepEqual(body.sections.map((s) => s.id), ['kpis', 'usage_cost']);
  assert.equal(body.sections[0].description, undefined); // descriptions were not chosen
  assert.equal(body.sections[0].howCalculated, undefined);
  assert.ok(body.scope.Period && body.caveat && body.contentHash);
  const logged = await one(`SELECT details FROM audit_events WHERE action='report.export' ORDER BY seq DESC LIMIT 1`);
  assert.equal(logged.details.format, 'json');
  assert.equal(logged.details.sha256, await sha(j.buf));
});

test('downloads never show more than the role allows, and follow the organisation download policy', async () => {
  const j = JSON.parse((await raw(R, dl({ widgets: 'kpis,usage_cost,audit_activity', format: 'json' }))).buf.toString());
  assert.deepEqual(j.sections.map((s) => s.status), ['ok', 'locked', 'locked']);
  assert.deepEqual(j.sections[1].rows, []);
  assert.equal((await raw(A, dl({ widgets: 'nope', format: 'pdf' }))).status, 400);
  const orgA = (await one(`SELECT id FROM organisations WHERE name='Org A'`)).id;
  await q(`UPDATE organisations SET settings = settings || '{"exportPolicy":"disabled"}'::jsonb WHERE id=$1`, [orgA]);
  assert.equal((await raw(A, dl({ widgets: 'kpis', format: 'csv' }))).status, 403);
  await q(`UPDATE organisations SET settings = settings || '{"exportPolicy":"permitted"}'::jsonb WHERE id=$1`, [orgA]);
});

test('the "auditors may download" setting is enforced', async () => {
  const orgA = (await one(`SELECT id FROM organisations WHERE name='Org A'`)).id;
  const AU = {};
  await member(orgA, 'auditor@example.com', 'auditor', AU);
  assert.equal((await raw(AU, dl({ widgets: 'kpis', format: 'csv' }))).status, 403);
  await q(`UPDATE organisations SET settings = settings || '{"auditorsCanExport":true}'::jsonb WHERE id=$1`, [orgA]);
  assert.equal((await raw(AU, dl({ widgets: 'kpis', format: 'csv' }))).status, 200);
  await q(`UPDATE organisations SET settings = settings - 'auditorsCanExport' WHERE id=$1`, [orgA]);
});

test('brief downloads: chosen parts only, omissions stated in the document, complete record always complete', async () => {
  const inv = await one(`SELECT id FROM investigations WHERE ref='INV-2026-0001'`);
  const content = { question: 'Is carbamazepine associated with severe skin reactions?', scope: 'FAERS, PubMed', assessment: { strength: 'moderate', label: 'Moderate evidence', rationale: 'Consistent reports.' },
    sections: [{ title: 'Findings', claims: [{ text: 'Reports are disproportionate.', refs: ['E1'], status: 'supported' }] }], verification: { statements: 1, supported: 1 }, removed: [{ text: 'It causes SJS.', reason: 'overstated' }] };
  await q(`UPDATE briefs SET content=$2 WHERE investigation_id=$1`, [inv.id, JSON.stringify(content)]);
  await q(`UPDATE evidence_items SET title='Contradicting cohort study', passage='No increased risk was found.' WHERE ref='E3'`);
  await q(`UPDATE investigations SET current_brief_version=1 WHERE id=$1`, [inv.id]);

  const full = await pdfText((await raw(A, `/investigations/${inv.id}/export?format=pdf`)).buf);
  assert.ok(full.includes('Review history') || full.includes('Evidence'));
  assert.ok(!full.includes('Left out of this download'));
  assert.ok(full.includes('No increased risk was found.'));

  const r = await raw(A, `/investigations/${inv.id}/export?format=pdf&sections=evidence,figures&evidence=list`);
  assert.equal(r.status, 200);
  const t = (await pdfText(r.buf)).replace(/\s+/g, ' ');
  assert.match(t, /Left out of this download at the requester's choice: Data quality notes; Sources searched; Sources set aside; Statements removed by the fact-checker; Review history/);
  assert.ok(t.includes('Contradicting cohort study'), 'contradicting evidence cannot be dropped on its own');
  assert.ok(!t.includes('No increased risk was found.'), 'list mode leaves out passages');
  assert.ok(t.includes('Moderate evidence') && t.includes('Record fingerprint'), 'assessment and fingerprint are always included');

  const w = await raw(A, `/investigations/${inv.id}/export?format=docx&sections=`);
  assert.equal(w.status, 200);
  assert.equal(w.buf.subarray(0, 2).toString(), 'PK');

  const rec = JSON.parse((await raw(A, `/investigations/${inv.id}/export?format=json&sections=`)).buf.toString());
  assert.equal(rec.evidence.length, 4);
  assert.ok(rec.reviewHistory.length >= 3);
  const logged = await one(`SELECT details FROM audit_events WHERE action='report.downloaded' AND details->>'fileName' LIKE '%.pdf' ORDER BY seq DESC LIMIT 1`);
  assert.equal(logged.details.omitted.length, 5);
  assert.equal(logged.details.sha256, await sha(r.buf));
});

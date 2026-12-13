// Usage by role: everyone sees their own; usage.view sees the organisation in detail; downloads
// follow the same rule. No network needed.
process.env.LOCAL_SEARCH_MODEL = 'off';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initDb, q, one, closeDb } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp } from '../src/server.js';
import { hashPassword } from '../src/auth/session.js';

let server; let root; let orgA;
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'PharmacoRAG' };
const A = {}; const B = {}; const I = {}; const V = {}; const L = {};
const ids = {};
async function api(jar, path, raw = false) {
  const res = await fetch(`${root}/api${path}`, { headers: { ...H, ...(jar.cookie ? { Cookie: jar.cookie } : {}) } });
  if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function login(jar, email) {
  const res = await fetch(`${root}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password: 'Password123' }) });
  jar.cookie = res.headers.get('set-cookie').split(';')[0];
}
async function member(email, roleKey, jar) {
  const u = await one(`INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING id`, [email, email.split('@')[0], await hashPassword('Password123')]);
  await q(`INSERT INTO memberships (org_id, user_id, role_id) VALUES ($1,$2,(SELECT id FROM roles WHERE org_id IS NULL AND key=$3))`, [orgA, u.id, roleKey]);
  await login(jar, email);
  return u.id;
}

before(async () => {
  await initDb({ memory: true });
  await migrate();
  server = buildApp().listen(0);
  root = `http://127.0.0.1:${server.address().port}`;
  for (const [jar, n, e] of [[A, 'Admin A', 'a@example.com'], [B, 'Admin B', 'b@example.com']]) {
    await fetch(`${root}/api/auth/signup`, { method: 'POST', headers: H, body: JSON.stringify({ name: n, email: e, password: 'Password123', organisation: n.replace('Admin', 'Org') }) })
      .then((r) => { jar.cookie = r.headers.get('set-cookie').split(';')[0]; });
  }
  orgA = (await one(`SELECT id FROM organisations WHERE name='Org A'`)).id;
  ids.inv = await member('investigator@example.com', 'investigator', I);
  ids.lead = await member('lead@example.com', 'pv_lead', L);
  await member('viewer@example.com', 'viewer', V);
  const usage = (usd, calls, models) => JSON.stringify({ estimatedUsd: usd, calls, inputTokens: calls * 1000, outputTokens: calls * 200, models });
  const inv = (await one(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan) VALUES ($1,'INV-1','Carbamazepine and skin','q?',$2,'{}') RETURNING id`, [orgA, ids.inv])).id;
  await q(`INSERT INTO runs (org_id, investigation_id, run_number, plan, plan_version, status, usage, started_by, trigger) VALUES
    ($1,$2,1,'{}',1,'completed',$4,$3,'manual'), ($1,$2,2,'{}',1,'completed',$5,NULL,'watch'), ($1,$2,3,'{}',1,'failed',$6,$7,'manual')`,
  [orgA, inv, ids.inv, usage(0.12, 20, { 'Qwen/Qwen3-30B': 15, 'Qwen/Qwen3-235B': 5 }), usage(0.01, 2, { 'Qwen/Qwen3-30B': 2 }), usage(0.03, 4, { 'Qwen/Qwen3-235B': 4 }), ids.lead]);
  await q(`INSERT INTO followups (org_id, investigation_id, question, asked_by, status, usage) VALUES ($1,$2,'why?',$3,'answered',$4)`, [orgA, inv, ids.inv, usage(0.02, 3, { 'Qwen/Qwen3-30B': 3 })]);
});
after(async () => { server.close(); await closeDb(); });

test('an investigator sees only their own usage', async () => {
  const r = await api(I, '/org/usage');
  assert.equal(r.status, 200);
  assert.equal(r.body.scope, 'personal');
  assert.equal(r.body.organisation, undefined);
  const m = r.body.mine;
  assert.deepEqual([m.runs.started, m.runs.automaticChecks, m.followUps, m.model.requests, m.estimatedUsd], [1, 1, 1, 23, 0.15]);
});

test('admins and safety leads see the organisation by month, person, investigation and model', async () => {
  for (const jar of [A, L]) {
    const r = (await api(jar, '/org/usage?months=12')).body;
    assert.equal(r.scope, 'organisation');
    assert.equal(r.months, 12);
    const o = r.organisation;
    assert.equal(o.months.length >= 12, true);
    assert.deepEqual([o.totals.runs, o.totals.automaticChecks, o.totals.followUps, o.totals.requests, o.totals.estimatedUsd], [3, 1, 1, 29, 0.18]);
    const inv = o.people.find((p) => p.email === 'investigator@example.com');
    assert.deepEqual([inv.runs, inv.followUps, inv.requests, inv.estimatedUsd], [1, 1, 23, 0.14]);
    assert.equal(o.investigations[0].ref, 'INV-1');
    assert.equal(o.investigations[0].automaticChecks, 1);
    assert.deepEqual(o.models.map((x) => [x.model, x.requests]), [['Qwen/Qwen3-30B', 20], ['Qwen/Qwen3-235B', 9]]);
  }
  const b = (await api(B, '/org/usage')).body.organisation;
  assert.equal(b.totals.runs, 0);
  assert.ok(!b.people.some((p) => p.email === 'investigator@example.com'));
});

test('usage downloads: the organisation workbook for usage.view, own usage for others, nothing for viewers', async () => {
  const x = await api(A, '/org/usage/export?format=xlsx&months=12', true);
  assert.equal(x.status, 200);
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['About', 'Your usage', 'By month', 'By person', 'By investigation', 'By model', 'Agent access']);
  assert.equal(x.headers.get('x-content-sha256'), (await import('node:crypto')).createHash('sha256').update(x.buf).digest('hex'));
  const own = await api(I, '/org/usage/export?format=xlsx', true);
  const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(own.buf);
  assert.deepEqual(wb2.worksheets.map((w) => w.name), ['About', 'Your usage']);
  const csv = (await api(I, '/org/usage/export?format=csv', true)).buf.toString();
  assert.ok(csv.includes('Your usage') && !csv.includes('By person'));
  assert.equal((await api(V, '/org/usage/export')).status, 403);
  assert.equal((await one(`SELECT count(*)::int AS n FROM audit_events WHERE action='usage.exported'`)).n, 3);
});

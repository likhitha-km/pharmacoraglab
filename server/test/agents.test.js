// Agent interfaces (MCP, A2A, agent tokens) and the reproducibility auditor. No network needed.
process.env.LOCAL_SEARCH_MODEL = 'off';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { initDb, q, one, closeDb } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp } from '../src/server.js';
import { hashPassword } from '../src/auth/session.js';
import { disproportionality } from '../src/pipeline/analytics.js';
import { tablesFrom, compare, reproduceFigures } from '../src/agents/reproducibility.js';
import { parseRequest, agentCard } from '../src/a2a/index.js';
import { computeDisproportionality } from '../src/mcp/signalTools.js';

let server; let root;
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'PharmacoRAG' };
const A = {}; const V = {}; const B = {};
let invA; let invB;

async function api(jar, method, path, body) {
  const res = await fetch(`${root}/api${path}`, { method, headers: { ...H, ...(jar.cookie ? { Cookie: jar.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  if (set) jar.cookie = set.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function mcp(method, params, token) {
  const res = await fetch(`${root}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const tool = (name, args, token) => mcp('tools/call', { name, arguments: args }, token);

before(async () => {
  await initDb({ memory: true });
  await migrate();
  server = buildApp().listen(0);
  root = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await api(A, 'POST', '/auth/signup', { name: 'Admin A', email: 'a@example.com', password: 'Password123', organisation: 'Org A' })).status, 201);
  assert.equal((await api(B, 'POST', '/auth/signup', { name: 'Admin B', email: 'b@example.com', password: 'Password123', organisation: 'Org B' })).status, 201);
  const orgA = await one(`SELECT id FROM organisations WHERE name='Org A'`);
  const orgB = await one(`SELECT id FROM organisations WHERE name='Org B'`);
  const ua = await one(`SELECT id FROM users WHERE email='a@example.com'`);
  const ub = await one(`SELECT id FROM users WHERE email='b@example.com'`);
  invA = (await one(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan, visibility) VALUES ($1,'INV-2026-0001','Visible A','Is x associated with y?',$2,'{"summary":"x"}','organisation') RETURNING id`, [orgA.id, ua.id])).id;
  await q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role) VALUES ($1,$2,$3,'owner')`, [invA, ua.id, orgA.id]);
  await q(`INSERT INTO briefs (org_id, investigation_id, version, origin, content) VALUES ($1,$2,1,'system',$3)`, [orgA.id, invA, JSON.stringify({ assessment: { label: 'Moderate' }, sections: [] })]);
  invB = (await one(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan) VALUES ($1,'INV-2026-0001','Secret B','Is z associated with w?',$2,'{"summary":"z"}') RETURNING id`, [orgB.id, ub.id])).id;
  const viewer = await one(`INSERT INTO users (email, name, password_hash) VALUES ('v@example.com','Viewer',$1) RETURNING id`, [await hashPassword('Password123')]);
  await q(`INSERT INTO memberships (org_id, user_id, role_id) VALUES ($1,$2,(SELECT id FROM roles WHERE org_id IS NULL AND key='viewer'))`, [orgA.id, viewer.id]);
  await api(V, 'POST', '/auth/login', { email: 'v@example.com', password: 'Password123' });
});
after(async () => { server.close(); await closeDb(); });

test('MCP server lists public and workspace tools', async () => {
  const init = await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.serverInfo.name, 'pharmacorag');
  const names = (await mcp('tools/list', {})).body.result.tools.map((t) => t.name);
  for (const n of ['screen_signal', 'search_literature', 'label_warnings', 'india_regulatory_actions', 'compute_disproportionality', 'list_investigations', 'get_brief', 'propose_investigation']) assert.ok(names.includes(n), n);
});

test('public calculation tool matches the pipeline’s tested method', async () => {
  const r = await tool('compute_disproportionality', { a: 120, drug_total: 5000, event_total: 9000, all_total: 20000000 });
  const expected = disproportionality(120, 5000, 9000, 20000000);
  assert.equal(r.body.result.structuredContent.ror, expected.ror);
  assert.equal(r.body.result.structuredContent.prrLow, expected.prrLow);
  assert.ok(computeDisproportionality({ a: 1, drug_total: 10, event_total: 10, all_total: 100 }).reason);
});

test('India regulatory actions are available without an account', async () => {
  const r = await tool('india_regulatory_actions', { medicine: 'nimesulide' });
  assert.ok(r.body.result.structuredContent.actions.length >= 2);
});

test('workspace tools refuse without a token, and a bad token is rejected', async () => {
  const r = await tool('list_investigations', {});
  assert.equal(r.body.result.isError, true);
  assert.equal((await tool('list_investigations', {}, 'prag_not-a-real-token')).status, 401);
});

test('agent tokens: read scope sees only its own organisation; cannot propose', async () => {
  const created = await api(A, 'POST', '/agent-access/tokens', { name: 'Claude Desktop', scopes: ['read'] });
  assert.equal(created.status, 201);
  const token = created.body.token;
  assert.match(token, /^prag_/);
  const list = await tool('list_investigations', {}, token);
  const refs = list.body.result.structuredContent.investigations.map((i) => i.title);
  assert.deepEqual(refs, ['Visible A']);
  const brief = await tool('get_brief', { investigation: 'INV-2026-0001' }, token);
  assert.equal(brief.body.result.structuredContent.title, 'Visible A');
  assert.match(brief.body.result.structuredContent.reviewStatus, /Not yet signed off/);
  // Org B's investigation with the same reference is never reachable.
  const other = await tool('get_brief', { investigation: invB }, token);
  assert.equal(other.body.result.isError, true);
  const propose = await tool('propose_investigation', { question: 'Is liver injury reported with nimesulide?' }, token);
  assert.equal(propose.body.result.isError, true);
  // Tokens are listed without their secret, and revoking stops them working.
  const listed = await api(A, 'GET', '/agent-access/tokens');
  assert.equal(listed.body.tokens[0].token, undefined);
  assert.equal(JSON.stringify(listed.body).includes(token), false);
  assert.equal((await api(A, 'DELETE', `/agent-access/tokens/${created.body.id}`)).status, 200);
  assert.equal((await tool('list_investigations', {}, token)).status, 401);
});

test('a viewer cannot create a token that proposes investigations', async () => {
  const r = await api(V, 'POST', '/agent-access/tokens', { name: 'Agent', scopes: ['propose'] });
  assert.equal(r.status, 400);
});

test('agent-created tokens never carry more than read/propose permissions', async () => {
  const { body } = await api(A, 'POST', '/agent-access/tokens', { name: 'Ops agent', scopes: ['read', 'propose'] });
  const { agentContext } = await import('../src/auth/agentTokens.js');
  const ctx = await agentContext(`Bearer ${body.token}`, '127.0.0.1');
  assert.deepEqual([...ctx.permissions].sort(), ['investigation.create', 'investigation.view_all']);
  assert.equal(ctx.user.is_platform_admin, false);
});

test('A2A agent card and message/send', async () => {
  const card = await (await fetch(`${root}/.well-known/agent-card.json`)).json();
  assert.equal(card.name, 'PharmacoRAG');
  for (const k of ['url', 'version', 'protocolVersion', 'capabilities', 'skills', 'defaultInputModes', 'defaultOutputModes']) assert.ok(card[k], k);
  assert.deepEqual(agentCard().skills.map((s) => s.id), card.skills.map((s) => s.id));
  const res = await (await fetch(`${root}/a2a`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: '1', method: 'message/send', params: { message: { role: 'user', messageId: 'm1', parts: [{ kind: 'text', text: 'india: nimesulide' }] } } }) })).json();
  assert.equal(res.result.kind, 'message');
  assert.match(res.result.parts[0].text, /nimesulide/i);
  const bad = await (await fetch(`${root}/a2a`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'nope' }) })).json();
  assert.equal(bad.error.code, -32601);
});

test('A2A request parsing', () => {
  assert.deepEqual(parseRequest('screen: carbamazepine | Stevens-Johnson syndrome'), { skill: 'screen', medicine: 'carbamazepine', reaction: 'Stevens-Johnson syndrome' });
  assert.equal(parseRequest('counter: pioglitazone | bladder cancer').skill, 'counter');
});

test('reproducibility auditor: tables come only from calculated ratios', () => {
  const dp = disproportionality(50, 2000, 4000, 1000000);
  const metrics = [
    { id: 'M1', key: 'pair_reports', display: '50', inputs: {} },
    { id: 'M2', key: 'ror', display: `${dp.ror} (95% range ${dp.rorLow}–${dp.rorHigh})`, inputs: { a: 50, b: 1950, c: 3950, d: 994050 } },
    { id: 'M3', key: 'ror', suppressed: true, display: 'Not calculated', inputs: { a: 1 } },
  ];
  assert.deepEqual(tablesFrom(metrics).map((t) => t.id), ['M2']);
  // A tampered figure is caught.
  const rows = compare(tablesFrom(metrics), { M2: { ror: dp.ror + 0.5, rorLow: dp.rorLow, rorHigh: dp.rorHigh } });
  assert.equal(rows[0].match, false);
});

let hasPython = true;
try { execFileSync('python3', ['--version']); } catch { hasPython = false; }
test('reproducibility auditor: independent Python reproduces the figures', { skip: !hasPython && 'python3 not installed' }, async () => {
  const metrics = [];
  let i = 0;
  for (const c of [[120, 5000, 9000, 20000000], [7, 800, 3000, 15000000], [3227, 69806, 79149, 21053771]]) {
    const dp = disproportionality(...c);
    i += 1;
    metrics.push({ id: `M${i}`, key: 'ror', display: `${dp.ror} (95% range ${dp.rorLow}–${dp.rorHigh})`, inputs: { a: dp.a, b: dp.b, c: dp.c, d: dp.d } });
    i += 1;
    metrics.push({ id: `M${i}`, key: 'prr', display: `${dp.prr} (95% range ${dp.prrLow}–${dp.prrHigh}); chi-squared ${dp.chi2}`, inputs: { a: dp.a, b: dp.b, c: dp.c, d: dp.d } });
  }
  const r = await reproduceFigures(metrics);
  assert.equal(r.status, 'verified', JSON.stringify(r.rows));
  assert.equal(r.rows.length, 6);
});

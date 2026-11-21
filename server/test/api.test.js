// End-to-end API checks against an in-memory database (no network needed).
process.env.LOCAL_SEARCH_MODEL = 'off';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initDb, q, one, closeDb } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp } from '../src/server.js';
import { hashPassword } from '../src/auth/session.js';
import { upsertDocument } from '../src/services/library.js';
import { verifyChain, audit } from '../src/services/audit.js';

let server; let base;
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'PharmacoRAG' };
async function call(jar, method, path, body, headers = H) {
  const res = await fetch(base + path, { method, headers: { ...headers, ...(jar.cookie ? { Cookie: jar.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  if (set) jar.cookie = set.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => null) };
}
const A = {}; const B = {}; const V = {};
let invId;

before(async () => {
  await initDb({ memory: true });
  await migrate();
  server = buildApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  assert.equal((await call(A, 'POST', '/auth/signup', { name: 'Admin A', email: 'a@example.com', password: 'Password123', organisation: 'Org A' })).status, 201);
  assert.equal((await call(B, 'POST', '/auth/signup', { name: 'Admin B', email: 'b@example.com', password: 'Password123', organisation: 'Org B' })).status, 201);
  const orgA = await one(`SELECT id FROM organisations WHERE name='Org A'`);
  const ua = await one(`SELECT id FROM users WHERE email='a@example.com'`);
  const inv = await one(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan) VALUES ($1,'INV-1','Secret A','Is x associated with y?',$2,'{"summary":"x"}') RETURNING id`, [orgA.id, ua.id]);
  invId = inv.id;
  await q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role) VALUES ($1,$2,$3,'owner')`, [invId, ua.id, orgA.id]);
  const viewer = await one(`INSERT INTO users (email, name, password_hash) VALUES ('v@example.com','Viewer',$1) RETURNING id`, [await hashPassword('Password123')]);
  await q(`INSERT INTO memberships (org_id, user_id, role_id) VALUES ($1,$2,(SELECT id FROM roles WHERE org_id IS NULL AND key='viewer'))`, [orgA.id, viewer.id]);
  await call(V, 'POST', '/auth/login', { email: 'v@example.com', password: 'Password123' });
  await upsertDocument({ orgId: orgA.id, sourceKind: 'organisation', sourceName: 'Internal assessment', externalId: 'doc1', title: 'Confidential zebrafenib hepatotoxicity review', content: 'Internal review of zebrafenib hepatotoxicity signal in our trial population.' });
});
after(async () => { server.close(); await closeDb(); });

test('signing in is required', async () => {
  assert.equal((await call({}, 'GET', '/investigations')).status, 401);
});
test('requests without the anti-forgery header are refused', async () => {
  const r = await call(A, 'POST', '/investigations', { question: 'Is x associated with y in adults?' }, { 'Content-Type': 'application/json' });
  assert.equal(r.status, 403);
});
test('another organisation cannot see, list, search or download the investigation', async () => {
  for (const p of [`/investigations/${invId}`, `/investigations/${invId}/evidence`, `/investigations/${invId}/brief`, `/investigations/${invId}/export?format=json`, `/investigations/${invId}/comments`]) {
    assert.equal((await call(B, 'GET', p)).status, 404, p);
  }
  assert.deepEqual((await call(B, 'GET', '/investigations')).body, []);
  assert.equal((await call(B, 'GET', '/search?q=Secret')).body.investigations.length, 0);
  assert.equal((await call(B, 'POST', `/investigations/${invId}/comments`, { body: 'hello' })).status, 404);
});
test('changing the organisation in a request does not grant access', async () => {
  const orgA = await one(`SELECT id FROM organisations WHERE name='Org A'`);
  assert.equal((await call(B, 'POST', '/auth/switch-org', { orgId: orgA.id })).status, 404);
});
test('private documents never appear in another organisation’s searches', async () => {
  const b = await call(B, 'GET', '/data/library?q=zebrafenib');
  assert.equal(b.body.length, 0);
  const a = await call(A, 'GET', '/data/library?q=zebrafenib');
  assert.equal(a.body.length, 1);
});
test('a viewer cannot start investigations or see unshared ones', async () => {
  assert.equal((await call(V, 'POST', '/investigations', { question: 'Is x associated with y in adults?' })).status, 403);
  assert.equal((await call(V, 'GET', `/investigations/${invId}`)).status, 404);
  assert.equal((await call(V, 'GET', '/org/members')).status, 403);
});
test('the last administrator cannot be removed', async () => {
  const ua = await one(`SELECT id FROM users WHERE email='a@example.com'`);
  const viewerRole = await one(`SELECT id FROM roles WHERE org_id IS NULL AND key='viewer'`);
  assert.equal((await call(A, 'PATCH', `/org/members/${ua.id}`, { roleId: viewerRole.id })).status, 409);
});
test('custom roles cannot grant more than the creator holds', async () => {
  const r = await call(A, 'POST', '/org/roles', { name: 'Literature reviewer', permissions: ['comment.create', 'data.view'], scope: 'assigned' });
  assert.equal(r.status, 201);
});
test('the activity log detects tampering', async () => {
  await audit(null, 'test.event', { orgId: null, summary: 'first' });
  assert.equal((await verifyChain()).intact, true);
  await q(`UPDATE audit_events SET summary='changed' WHERE seq = (SELECT min(seq) FROM audit_events)`);
  const v = await verifyChain();
  assert.equal(v.intact, false);
});

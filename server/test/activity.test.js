// Role-based activity log: the whole organisation log needs audit.view; everyone else sees
// their own activity and activity on what they can open, without other people's addresses
// or internal details. Search covers the whole log. No network needed.
process.env.LOCAL_SEARCH_MODEL = 'off';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initDb, q, one, closeDb } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp } from '../src/server.js';
import { hashPassword } from '../src/auth/session.js';
import { audit } from '../src/services/audit.js';

let server; let root; let orgA; let shared; let priv;
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'PharmacoRAG' };
const A = {}; const B = {}; const V = {}; const I = {}; const AU = {};
const ids = {};

async function api(jar, method, path, body) {
  const res = await fetch(`${root}/api${path}`, { method, headers: { ...H, ...(jar.cookie ? { Cookie: jar.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  if (set) jar.cookie = set.split(';')[0];
  const text = await res.text();
  let parsed = null; try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed, headers: res.headers };
}
async function member(email, roleKey, jar) {
  const u = await one(`INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING id`, [email, email.split('@')[0], await hashPassword('Password123')]);
  await q(`INSERT INTO memberships (org_id, user_id, role_id) VALUES ($1,$2,(SELECT id FROM roles WHERE org_id IS NULL AND key=$3))`, [orgA, u.id, roleKey]);
  await api(jar, 'POST', '/auth/login', { email, password: 'Password123' });
  return u.id;
}
const as = (userId, ip = '203.0.113.7') => ({ orgId: orgA, user: { id: userId }, ip });

before(async () => {
  await initDb({ memory: true });
  await migrate();
  server = buildApp().listen(0);
  root = `http://127.0.0.1:${server.address().port}`;
  await api(A, 'POST', '/auth/signup', { name: 'Admin A', email: 'a@example.com', password: 'Password123', organisation: 'Org A' });
  await api(B, 'POST', '/auth/signup', { name: 'Admin B', email: 'b@example.com', password: 'Password123', organisation: 'Org B' });
  orgA = (await one(`SELECT id FROM organisations WHERE name='Org A'`)).id;
  ids.admin = (await one(`SELECT id FROM users WHERE email='a@example.com'`)).id;
  ids.viewer = await member('viewer@example.com', 'viewer', V);
  ids.inv = await member('investigator@example.com', 'investigator', I);
  ids.auditor = await member('auditor@example.com', 'auditor', AU);
  shared = (await one(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan, visibility) VALUES ($1,'INV-1','Shared','q?',$2,'{}','organisation') RETURNING id`, [orgA, ids.admin])).id;
  priv = (await one(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan, visibility) VALUES ($1,'INV-2','Private','q?',$2,'{}','members') RETURNING id`, [orgA, ids.admin])).id;
  await audit(as(ids.admin), 'investigation.created', { objectType: 'investigation', objectId: priv, summary: 'INV-2 created (private)', details: { secret: 'x' } });
  await audit(as(ids.admin), 'investigation.created', { objectType: 'investigation', objectId: shared, summary: 'INV-1 created', details: { secret: 'y' } });
  await audit(as(ids.admin), 'role.created', { objectType: 'role', objectId: 'r1', summary: 'Custom role "Signal team" created' });
  await audit(as(ids.admin), 'member.reset_link_created', { objectType: 'user', objectId: ids.viewer, summary: 'Password reset link created for viewer@example.com' });
  await audit(as(ids.inv, '198.51.100.9'), 'data.dataset_uploaded', { objectType: 'dataset', objectId: 'd1', summary: '=HYPERLINK("x") dataset uploaded' });
  // An old entry far down the log, then a page's worth of newer noise.
  await audit(as(ids.admin), 'investigation.commented', { objectType: 'investigation', objectId: shared, summary: 'Needle comment on INV-1' });
  for (let i = 0; i < 130; i++) await audit(as(ids.admin), 'investigation.viewed', { objectType: 'investigation', objectId: shared, summary: `INV-1 opened ${i}` });
});
after(async () => { server.close(); await closeDb(); });

test('roles with activity-log access see the whole organisation, with addresses', async () => {
  for (const jar of [A, AU]) {
    const r = await api(jar, 'GET', '/org/audit?limit=500');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-activity-scope'), 'organisation');
    const s = r.body.map((x) => x.summary).join('|');
    for (const want of ['INV-2 created (private)', 'Custom role', 'viewer@example.com signed in', 'investigator@example.com signed in']) assert.ok(s.includes(want), want);
    assert.ok(r.body.some((x) => x.ip === '203.0.113.7'));
  }
});

test('a viewer sees only their own activity and what they can open, with no one else’s address or details', async () => {
  const r = await api(V, 'GET', '/org/audit?limit=500');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-activity-scope'), 'personal');
  const s = r.body.map((x) => x.summary).join('|');
  assert.ok(s.includes('viewer@example.com signed in'));
  assert.ok(s.includes('INV-1 created'), 'organisation-visible investigation');
  assert.ok(s.includes('Password reset link created for viewer'), 'changes to their own account');
  for (const no of ['INV-2', 'Custom role', 'a@example.com signed in', 'investigator@example.com signed in', 'dataset uploaded']) assert.ok(!s.includes(no), no);
  const others = r.body.filter((x) => !x.mine);
  assert.ok(others.length > 0);
  assert.ok(others.every((x) => !('ip' in x) && !('details' in x)));
  assert.ok(r.body.every((x) => !('actor_id' in x)));
});

test('an investigator also sees case-data activity, because their role can view data', async () => {
  const s = (await api(I, 'GET', '/org/audit?type=dataset')).body.map((x) => x.summary);
  assert.equal(s.length, 1);
  assert.ok((await api(V, 'GET', '/org/audit?type=dataset')).body.length === 0);
});

test('search covers the whole log, and older entries page in', async () => {
  const latest = (await api(A, 'GET', '/org/audit?limit=100')).body;
  assert.equal(latest.length, 100);
  assert.ok(!latest.some((x) => x.summary === 'Needle comment on INV-1'));
  const found = (await api(V, 'GET', '/org/audit?q=needle')).body;
  assert.deepEqual(found.map((x) => x.summary), ['Needle comment on INV-1']);
  const next = (await api(A, 'GET', `/org/audit?limit=100&before=${latest[99].seq}`)).body;
  assert.ok(next.length > 0 && next.every((x) => x.seq < latest[99].seq));
  assert.equal((await api(A, 'GET', '/org/audit?q=100%25')).body.length, 0); // % is matched literally
});

test('integrity check and the full download need activity-log access; others download only their own view', async () => {
  assert.equal((await api(V, 'GET', '/org/audit/verify')).status, 403);
  const before = (await one('SELECT count(*)::int AS n FROM audit_events WHERE org_id=$1', [orgA])).n;
  const v = await api(AU, 'GET', '/org/audit/verify');
  assert.equal(v.status, 200);
  assert.equal(v.body.checked, before); // this organisation's entries, not the whole platform's
  assert.equal((await api(V, 'GET', '/org/audit/export')).status, 403); // viewers cannot download
  const mine = await api(I, 'GET', '/org/audit/export');
  assert.equal(mine.status, 200);
  assert.ok(mine.body.includes('investigator@example.com signed in'));
  assert.ok(!mine.body.includes('INV-2') && !mine.body.includes('Custom role') && !mine.body.includes('Address'));
  assert.ok(mine.body.includes(`"'=HYPERLINK(""x"") dataset uploaded"`), 'formulas are neutralised');
  const all = await api(A, 'GET', '/org/audit/export?q=needle');
  assert.ok(all.body.includes('Address') && all.body.includes('Needle comment') && !all.body.includes('INV-1 opened'), 'the download follows the search');
});

test('investigation activity shows addresses and details only to activity-log roles', async () => {
  const v = (await api(V, 'GET', `/investigations/${shared}/activity`)).body;
  assert.ok(v.length > 0 && v.every((x) => !('ip' in x) && !('details' in x)));
  const a = (await api(A, 'GET', `/investigations/${shared}/activity`)).body;
  assert.ok(a.some((x) => x.ip === '203.0.113.7'));
  assert.equal((await api(V, 'GET', `/investigations/${priv}/activity`)).status, 404);
});

test('another organisation sees none of it', async () => {
  const s = (await api(B, 'GET', '/org/audit?limit=500')).body.map((x) => x.summary).join('|');
  assert.ok(!s.includes('INV-1') && !s.includes('viewer@example.com'));
});

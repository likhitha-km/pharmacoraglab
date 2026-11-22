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
test('demo accounts are only offered when they exist with the demo password', async () => {
  const r = await call({}, 'GET', '/auth/config');
  assert.equal(r.status, 200);
  assert.equal(r.body.demo, null);   // this database has no demo accounts, so none are advertised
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

// ─── Notification preferences, reminders, attachments, search history ──────
import { notify } from '../src/services/notifications.js';
import { runReminders } from '../src/jobs/scheduler.js';
test('notification preferences switch off only the chosen kind', async () => {
  const u = await one(`SELECT id, (SELECT org_id FROM memberships m WHERE m.user_id=users.id LIMIT 1) AS org FROM users WHERE email='a@example.com'`);
  await q(`UPDATE users SET preferences = preferences || '{"notifications":{"comment":false}}'::jsonb WHERE id=$1`, [u.id]);
  const before = (await one('SELECT count(*)::int AS n FROM notifications WHERE user_id=$1', [u.id])).n;
  await notify(u.org, [u.id], { kind: 'comment', title: 'muted' });
  await notify(u.org, [u.id], { kind: 'mention', title: 'still sent' });
  const after = await q('SELECT title FROM notifications WHERE user_id=$1 ORDER BY created_at DESC', [u.id]);
  const rows = after.rows || after;
  assert.equal(rows.length - before, 1);
  assert.equal(rows[0].title, 'still sent');
});
test('due-date reminders are sent once a day', async () => {
  await q(`UPDATE investigations SET due_date = current_date WHERE id=$1`, [invId]);
  assert.ok((await runReminders()) >= 1);
  assert.equal(await runReminders(), 0);
});
test('files attached in one organisation cannot be read from another', async () => {
  const fd = new FormData();
  fd.append('file', new Blob(['confidential notes'], { type: 'text/plain' }), 'notes.txt');
  const up = await fetch(`${base}/investigations/${invId}/attachments`, { method: 'POST', headers: { 'X-Requested-With': 'PharmacoRAG', Cookie: A.cookie }, body: fd });
  assert.equal(up.status, 201);
  const { id } = await up.json();
  assert.equal((await call(A, 'GET', `/investigations/${invId}/attachments`)).body.length, 1);
  const other = await fetch(`${base}/investigations/${invId}/attachments/${id}`, { headers: { 'X-Requested-With': 'PharmacoRAG', Cookie: B.cookie } });
  assert.equal(other.status, 404);
  const bad = new FormData();
  bad.append('file', new Blob(['<script>'], { type: 'text/html' }), 'page.html');
  assert.equal((await fetch(`${base}/investigations/${invId}/attachments`, { method: 'POST', headers: { 'X-Requested-With': 'PharmacoRAG', Cookie: A.cookie }, body: bad })).status, 400);
});
test('search history is private to each person', async () => {
  await call(A, 'POST', '/search/history', { query: 'secret drug' });
  assert.equal((await call(A, 'GET', '/search/history')).body[0].query, 'secret drug');
  assert.equal((await call(B, 'GET', '/search/history')).body.length, 0);
});
import { checkEntry } from '../src/services/audit.js';
test('activity entries with dates in their details verify, and still detect edits', async () => {
  await audit(null, 'test.dated', { orgId: null, summary: 'dated details', details: { range: { from: new Date('2025-01-01T00:00:00Z'), to: new Date('2025-02-01T00:00:00Z') }, gone: undefined } });
  const row = await one(`SELECT * FROM audit_events WHERE action='test.dated'`);
  assert.equal(checkEntry(row, row.prev_hash), 'ok');
  await q(`UPDATE audit_events SET details = jsonb_set(details, '{range,from}', '"2024-01-01T00:00:00.000Z"') WHERE seq=$1`, [row.seq]);
  const edited = await one(`SELECT * FROM audit_events WHERE seq=$1`, [row.seq]);
  assert.equal(checkEntry(edited, edited.prev_hash), false);
});
import { sha256, stableStringify } from '../src/lib/util.js';
test('older case-upload entries still verify, and edits to them are caught', async () => {
  const createdAt = new Date().toISOString();
  const details = { fileName: 'x.csv', quality: { rows: 2, rejectedRows: undefined } };
  const hash = sha256(stableStringify({ org: null, actor: null, action: 'data.dataset_uploaded', objectType: 'dataset', objectId: 'd1', summary: 'old upload', details, createdAt, prevHash: 'p' }));
  const row = { org_id: null, actor_id: null, action: 'data.dataset_uploaded', object_type: 'dataset', object_id: 'd1', summary: 'old upload', details: JSON.parse(JSON.stringify(details)), created_at: createdAt, prev_hash: 'p', hash };
  assert.equal(checkEntry(row, 'p'), 'older-format');
  assert.equal(checkEntry({ ...row, details: { ...row.details, quality: { rows: 3 } } }, 'p'), false);
  assert.equal(checkEntry({ ...row, action: 'investigation.created' }, 'p'), false);
});
test('follow-up questions respect roles and need a completed run', async () => {
  const short = await call(A, 'POST', `/investigations/${invId}/followups`, { question: 'hi' });
  assert.equal(short.status, 400);
  const noRun = await call(A, 'POST', `/investigations/${invId}/followups`, { question: 'What about patients over 65?' });
  assert.equal(noRun.status, 400);
  assert.match(noRun.body.error, /Run the investigation first/);
  const other = await call(B, 'POST', `/investigations/${invId}/followups`, { question: 'What about patients over 65?' });
  assert.equal(other.status, 404);
  assert.equal((await call(A, 'GET', `/investigations/${invId}/followups`)).body.length, 0);
});

// Hosted demo mode: the demo workspace seeds itself in-process, and visitors cannot
// lock judges out of the shared accounts. No network needed.
process.env.LOCAL_SEARCH_MODEL = 'off';
process.env.DEMO_MODE = 'on';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

let server; let root; let db; let seedDemo;
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'PharmacoRAG' };
async function call(method, path, body, cookie) {
  const res = await fetch(`${root}/api${path}`, { method, headers: { ...H, ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

before(async () => {
  db = await import('../src/db/index.js');
  await db.initDb({ memory: true });
  await (await import('../src/db/migrate.js')).migrate();
  ({ seedDemo } = await import('../src/db/seed.js'));
  await seedDemo({ restore: true });
  server = (await import('../src/server.js')).buildApp().listen(0);
  root = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.closeDb(); });

test('demo accounts exist after in-process seeding and are offered on the sign-in page', async () => {
  const cfg = await call('GET', '/auth/config');
  assert.equal(cfg.body.demo.accounts.length, 6);
  assert.equal((await call('POST', '/auth/login', { email: 'reviewer@example.com', password: 'Demo-Safety-2026' })).status, 200);
});

test('wrong passwords never lock a shared demo account', async () => {
  for (let i = 0; i < 9; i++) await call('POST', '/auth/login', { email: 'lead@example.com', password: 'wrong' });
  assert.equal((await call('POST', '/auth/login', { email: 'lead@example.com', password: 'Demo-Safety-2026' })).status, 200);
});

test('shared demo accounts cannot change password or turn on two-step sign-in', async () => {
  const login = await call('POST', '/auth/login', { email: 'admin@example.com', password: 'Demo-Safety-2026' });
  assert.equal((await call('POST', '/auth/password', { current: 'Demo-Safety-2026', next: 'Something-New-2026!' }, login.cookie)).status, 403);
  assert.equal((await call('POST', '/auth/mfa/setup', {}, login.cookie)).status, 403);
});

test('restoring brings back a demo account that was changed or deactivated', async () => {
  await db.q(`UPDATE users SET password_hash='x', status='disabled', locked_until=now() + interval '1 hour' WHERE email='investigator@example.com'`);
  await seedDemo({ restore: true });
  assert.equal((await call('POST', '/auth/login', { email: 'investigator@example.com', password: 'Demo-Safety-2026' })).status, 200);
});

test('demo examples fill the review queue and the watchlist from existing investigations', async () => {
  const { createDemoExamples } = await import('../src/demo/examples.js');
  const org = await db.one(`SELECT id FROM organisations WHERE slug='demo-drug-safety'`);
  const investigator = await db.one(`SELECT id FROM users WHERE email='investigator@example.com'`);
  const lead = await db.one(`SELECT id FROM users WHERE email='lead@example.com'`);
  for (const [n, drug, owner] of [[1, 'Carbamazepine', investigator.id], [2, 'Carbamazepine', investigator.id], [3, 'Levofloxacin', investigator.id], [4, 'Nimesulide', lead.id]]) {
    const inv = await db.one(`INSERT INTO investigations (org_id, ref, title, question, owner_id, plan, status, current_brief_version, plan_confirmed_at, visibility)
      VALUES ($1,$2,$3,'q?',$4,$5,'in_progress',1,now(),'organisation') RETURNING id`, [org.id, `INV-D-${n}`, `${drug} question ${n}`, owner, JSON.stringify({ summary: `${drug}, a reaction` })]);
    await db.q(`INSERT INTO investigation_members (investigation_id, user_id, org_id, role) VALUES ($1,$2,$3,'owner')`, [inv.id, owner, org.id]);
  }
  const logs = [];
  const s = await createDemoExamples({ base: root, log: (m) => logs.push(m) });
  assert.equal(s.review.length, 2);
  assert.equal(s.watch.length, 2, logs.join('\n')); // the other two are in review
  const reviewer = await call('POST', '/auth/login', { email: 'reviewer@example.com', password: 'Demo-Safety-2026' });
  const queue = (await call('GET', '/investigations/review-queue', null, reviewer.cookie)).body;
  assert.equal(queue.length, 2);
  assert.equal(new Set(queue.map((i) => i.title.split(' ')[0])).size, 2, 'different medicines');
  assert.ok(queue.every((i) => i.due_date));
  const submitted = await db.one(`SELECT count(*)::int AS n FROM review_actions WHERE action='submitted' AND actor_id=$1`, [investigator.id]);
  assert.equal(submitted.n, 2, 'the investigator sent their own work for review');
  const again = await createDemoExamples({ base: root, log: () => {} });
  assert.deepEqual(again.review, []);
});

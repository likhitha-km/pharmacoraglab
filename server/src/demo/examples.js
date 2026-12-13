/**
 * Demo examples for the review queue and the watchlist.
 *
 * Everything goes through the public API as the demo people (investigator, safety lead),
 * so the examples carry a genuine audit trail, notifications and review history.
 * It prefers existing investigations that already have a brief. With `allowNew`, when the
 * workspace has none, it creates and runs new ones against the live sources first.
 * Safe to run again: it only adds what is missing.
 */
import { DEMO_PASSWORD } from '../auth/demo.js';

const NEW_QUESTIONS = [
  { question: 'Is there evidence of severe skin reactions with Tegretol in Indian patients, and what supports or contradicts it?', priority: 'high' },
  { question: 'Is nimesulide associated with liver injury, and how does the evidence compare across sources?', priority: 'normal' },
  { question: 'Does levofloxacin cause tendon rupture in older adults?', priority: 'normal' },
];
const WANT_REVIEW = 2;
const WANT_WATCH = 3;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

function client(base) {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(`${base}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PharmacoRAG', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => null);
    if (!res.ok) { const e = new Error(data?.error || `${method} ${path}: ${res.status}`); e.status = res.status; throw e; }
    return data;
  };
  return { call, login: (email) => call('POST', '/auth/login', { email, password: DEMO_PASSWORD }) };
}

async function waitForRun(api, id, log, timeoutMs) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const inv = await api.call('GET', `/investigations/${id}`);
    if (inv.run_state !== 'running' && inv.current_brief_version > 0) return inv;
    if (inv.run_state !== 'running' && inv.latestRun && inv.latestRun.status !== 'running') return inv;
    if (Date.now() > until) { log(`  ${inv.ref}: still running, moving on`); return inv; }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

export async function createDemoExamples({ base, allowNew = false, log = console.log, runTimeoutMs = 8 * 60e3 } = {}) {
  const lead = client(base);
  await lead.login('lead@example.com');
  const people = await lead.call('GET', '/org/people');
  const reviewer = people.find((p) => p.email === 'reviewer@example.com');
  if (!reviewer) throw new Error('The demo reviewer does not exist. Run the demo seed first.');
  const demoEmails = new Map(people.map((p) => [p.id, p.email]));

  let all = await lead.call('GET', '/investigations');
  const ready = (i) => i.current_brief_version > 0 && i.run_state !== 'running';
  if (allowNew && all.filter(ready).length < 2) {
    // A fresh workspace: create investigations as the investigator and run them on live sources.
    const inv = client(base);
    await inv.login('investigator@example.com');
    for (const n of NEW_QUESTIONS.slice(0, 3 - all.filter(ready).length)) {
      const created = await inv.call('POST', '/investigations', { ...n, visibility: 'organisation' });
      log(`Created ${created.ref}; confirming the plan and running it on live sources…`);
      try { await inv.call('POST', `/investigations/${created.id}/plan/confirm`); await waitForRun(inv, created.id, log, runTimeoutMs); } catch (e) { log(`  ${created.ref}: ${e.message}`); }
    }
    all = await lead.call('GET', '/investigations');
  }

  const summary = { review: [], watch: [] };
  // ─── Review queue ────────────────────────────────────────────────────────
  const queue = await lead.call('GET', '/investigations/review-queue');
  const candidates = all.filter((i) => ready(i) && ['in_progress', 'changes_requested'].includes(i.status) && i.owner_id !== reviewer.id)
    // Investigator-owned work first: that is the normal hand-off to a medical reviewer.
    .sort((a, b) => (demoEmails.get(b.owner_id) === 'investigator@example.com') - (demoEmails.get(a.owner_id) === 'investigator@example.com'));
  const plans = [
    { dueDate: day(3), priority: 'high', note: 'Signal looks strong across FAERS and the literature. Please check the counter-evidence section and the label wording before sign-off.' },
    { dueDate: day(-1), priority: 'urgent', note: 'Regulatory action in India is relevant here. Needed for the safety committee this week.' },
  ];
  // One per medicine, so the queue shows different questions.
  const medicine = (i) => (i.scope || i.title).split(/[ ,(]/)[0].toLowerCase();
  const used = new Set(queue.map(medicine));
  const picks = [];
  for (const c of candidates) { if (picks.length >= WANT_REVIEW - queue.length) break; if (used.has(medicine(c))) continue; used.add(medicine(c)); picks.push(c); }
  for (const inv of picks) {
    const p = plans[summary.review.length];
    try {
      await lead.call('PATCH', `/investigations/${inv.id}`, { dueDate: p.dueDate, priority: p.priority });
      // The owner sends it, if they are a demo person who can; otherwise the safety lead does.
      const ownerEmail = demoEmails.get(inv.owner_id);
      let sender = lead;
      if (ownerEmail && ownerEmail !== 'lead@example.com' && ownerEmail.endsWith('@example.com')) {
        const c = client(base);
        try { await c.login(ownerEmail); sender = c; } catch { /* fall back to the lead */ }
      }
      try { await sender.call('POST', `/investigations/${inv.id}/submit`, { reviewerId: reviewer.id, note: p.note }); } catch (e) {
        if (sender === lead || e.status !== 403) throw e;
        await lead.call('POST', `/investigations/${inv.id}/submit`, { reviewerId: reviewer.id, note: p.note });
      }
      summary.review.push(inv.ref);
      log(`Review queue: ${inv.ref} sent to ${reviewer.name} (due ${p.dueDate}).`);
    } catch (e) { log(`Review queue: ${inv.ref} skipped (${e.message})`); }
  }

  // ─── Watchlist ───────────────────────────────────────────────────────────
  all = await lead.call('GET', '/investigations');
  const watched = all.filter((i) => i.watch_enabled).length;
  const intervals = [7, 30, 7];
  const watchable = all.filter((i) => !i.watch_enabled && i.current_brief_version > 0 && i.status !== 'archived' && !summary.review.includes(i.ref))
    // Signed-off work first (watching for new evidence after sign-off), then open work.
    .sort((a, b) => (b.status === 'reviewed') - (a.status === 'reviewed'));
  const seenTitles = new Set();
  for (const inv of watchable) {
    if (summary.watch.length >= Math.max(0, WANT_WATCH - watched)) break;
    const key = inv.title.toLowerCase();
    if (seenTitles.has(key)) continue; // one watch per question
    seenTitles.add(key);
    const everyDays = intervals[summary.watch.length];
    try {
      await lead.call('POST', `/investigations/${inv.id}/watch`, { enabled: true, everyDays });
      summary.watch.push(inv.ref);
      log(`Watchlist: ${inv.ref} re-checked every ${everyDays} days.`);
    } catch (e) { log(`Watchlist: ${inv.ref} skipped (${e.message})`); }
  }
  if (!summary.review.length && !summary.watch.length) log(`Nothing to add: the review queue has ${queue.length} and the watchlist has ${watched}.`);
  return summary;
}

import cron from 'node-cron';
import { q, many } from '../db/index.js';
import { config } from '../config.js';
import { startRun } from '../pipeline/orchestrator.js';
import { audit } from '../services/audit.js';
import { upsertDocument } from '../services/library.js';
import { INDIA_REGULATORY } from '../data/india_regulatory.js';

/** Re-check watched investigations whose interval has passed. */
export async function runWatchChecks() {
  const due = await many(`SELECT * FROM investigations WHERE watch_enabled AND status <> 'archived' AND plan_confirmed_at IS NOT NULL
    AND (watch_last_at IS NULL OR watch_last_at < now() - (watch_every_days || ' days')::interval) AND run_state <> 'running' ORDER BY watch_last_at NULLS FIRST LIMIT 25`);
  for (const inv of due) {
    try {
      await q('UPDATE investigations SET watch_last_at=now() WHERE id=$1', [inv.id]);
      await startRun({ orgId: inv.org_id, user: null }, inv, { trigger: 'watch' });
    } catch (e) {
      console.warn('[watch] could not check', inv.ref, e.message);
    }
  }
  return due.length;
}

/** Apply each organisation's retention setting and clear expired source copies. */
export async function runRetention() {
  await q('DELETE FROM source_cache WHERE expires_at < now()');
  const orgs = await many(`SELECT id, (settings->>'retentionDays')::int AS days FROM organisations WHERE COALESCE((settings->>'retentionDays')::int,0) > 0`);
  for (const o of orgs) {
    const n = await q(`DELETE FROM notifications WHERE org_id=$1 AND created_at < now() - ($2 || ' days')::interval`, [o.id, String(o.days)]);
    const ds = await many(`SELECT id, name FROM case_datasets WHERE org_id=$1 AND status IN ('archived','superseded') AND created_at < now() - ($2 || ' days')::interval`, [o.id, String(o.days)]);
    for (const d of ds) {
      await q('DELETE FROM case_datasets WHERE id=$1', [d.id]);
      await audit(null, 'retention.dataset_deleted', { orgId: o.id, objectType: 'dataset', objectId: d.id, summary: `Archived dataset "${d.name}" permanently deleted under the ${o.days}-day retention policy` });
    }
    if (n.affectedRows || n.rowCount) { /* silent */ }
  }
}

/** Load the curated regulatory actions into the shared evidence library. */
export async function seedPublicLibrary() {
  for (const a of INDIA_REGULATORY) {
    await upsertDocument({
      orgId: null, sourceKind: 'regulatory', sourceName: a.authority, externalId: a.id, title: a.title, url: a.url, publishedAt: a.date,
      jurisdiction: a.id.startsWith('WHO') ? 'Global (WHO)' : 'India', license: 'Public notice (summary)', studyType: a.action, content: a.text,
      metadata: { drugs: a.drugs, events: a.events },
    });
  }
}

export function startScheduler() {
  cron.schedule(config.watchCron, () => { runWatchChecks().catch((e) => console.error('[watch]', e.message)); });
  cron.schedule('40 3 * * *', () => { runRetention().catch((e) => console.error('[retention]', e.message)); });
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb, db, one, q } from './index.js';
import { SYSTEM_ROLES } from '../permissions/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_TEMPLATES = [
  { name: 'Reaction check for one medicine', description: 'Is a specific reaction reported with a medicine, and what supports or contradicts it?',
    question: 'Is there evidence of [reaction] with [medicine], and what supports or contradicts it?' },
  { name: 'India-focused signal review', description: 'Focus on Indian reports, CDSCO/PvPI actions and studies from India.',
    question: 'Is there evidence of [reaction] with [medicine] in Indian patients over the last 5 years?', defaults: { geography: 'IN' } },
  { name: 'Children', description: 'Paediatric safety question.',
    question: 'Is [medicine] associated with [reaction] in children?', defaults: { population: ['children'] } },
  { name: 'Pregnancy', description: 'Exposure during pregnancy and outcomes for the baby.',
    question: 'What is the evidence on [medicine] use during pregnancy and birth defects?', defaults: { population: ['pregnancy'] } },
  { name: 'Compare two medicines', description: 'Is the reaction reported more with one medicine than another?',
    question: 'Is [reaction] reported more often with [medicine] compared with [other medicine]?' },
  { name: 'Overall safety profile', description: 'All reported reactions for a medicine, with labels and regulatory history.',
    question: 'What are the main reported safety concerns for [medicine]?' },
];

export async function migrate() {
  await initDb();
  const sql = fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');
  await db().exec(sql);
  for (const r of SYSTEM_ROLES) {
    const existing = await one(`SELECT id FROM roles WHERE org_id IS NULL AND key=$1`, [r.key]);
    if (existing) {
      await q('UPDATE roles SET name=$2, description=$3, level=$4, permissions=$5, scope=$6, is_system=true WHERE id=$1',
        [existing.id, r.name, r.description, r.level, JSON.stringify(r.permissions), r.scope]);
    } else {
      await q('INSERT INTO roles (org_id, key, name, description, level, permissions, scope, is_system) VALUES (NULL,$1,$2,$3,$4,$5,$6,true)',
        [r.key, r.name, r.description, r.level, JSON.stringify(r.permissions), r.scope]);
    }
  }
  const t = await one('SELECT count(*)::int AS n FROM templates WHERE org_id IS NULL');
  if (!t.n) {
    for (const tp of DEFAULT_TEMPLATES) {
      await q('INSERT INTO templates (org_id, name, description, question, defaults) VALUES (NULL,$1,$2,$3,$4)', [tp.name, tp.description, tp.question, JSON.stringify(tp.defaults || {})]);
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  migrate().then(() => { console.log('Database ready.'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
}

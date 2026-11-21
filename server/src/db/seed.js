/**
 * Creates a demonstration organisation with one person per role.
 * Usage: npm run seed   (password from SEED_PASSWORD, default shown below)
 */
import { migrate } from './migrate.js';
import { q, one, closeDb } from './index.js';
import { hashPassword } from '../auth/session.js';

const PASSWORD = process.env.SEED_PASSWORD || 'Demo-Safety-2026';
const ORG = { name: 'Demo Drug Safety Team', slug: 'demo-drug-safety', industry: 'Pharmaceutical company', size: '11–50', region: 'India' };
const PEOPLE = [
  ['Asha Rao', 'admin@example.com', 'org_admin'],
  ['Dr. Meera Iyer', 'lead@example.com', 'pv_lead'],
  ['Arjun Mehta', 'investigator@example.com', 'investigator'],
  ['Dr. Kavya Nair', 'reviewer@example.com', 'medical_reviewer'],
  ['Rahul Verma', 'auditor@example.com', 'auditor'],
  ['Priya Shah', 'viewer@example.com', 'viewer'],
];

async function main() {
  await migrate();
  let org = await one('SELECT * FROM organisations WHERE slug=$1', [ORG.slug]);
  if (!org) org = await one('INSERT INTO organisations (name, slug, industry, size, region) VALUES ($1,$2,$3,$4,$5) RETURNING *', [ORG.name, ORG.slug, ORG.industry, ORG.size, ORG.region]);
  const hash = await hashPassword(PASSWORD);
  for (const [name, email, roleKey] of PEOPLE) {
    const role = await one('SELECT id FROM roles WHERE org_id IS NULL AND key=$1', [roleKey]);
    let u = await one('SELECT id FROM users WHERE email=$1', [email]);
    if (!u) u = await one('INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING id', [email, name, hash]);
    await q(`INSERT INTO memberships (org_id, user_id, role_id) VALUES ($1,$2,$3) ON CONFLICT (org_id, user_id) DO UPDATE SET role_id=$3, status='active'`, [org.id, u.id, role.id]);
  }
  let team = await one('SELECT id FROM teams WHERE org_id=$1 AND name=$2', [org.id, 'Neurology & CNS']);
  if (!team) team = await one('INSERT INTO teams (org_id, name, description) VALUES ($1,$2,$3) RETURNING id', [org.id, 'Neurology & CNS', 'Antiepileptics and other CNS medicines']);
  for (const email of ['investigator@example.com', 'reviewer@example.com', 'lead@example.com']) {
    const u = await one('SELECT id FROM users WHERE email=$1', [email]);
    await q('INSERT INTO team_members (team_id, user_id, org_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [team.id, u.id, org.id]);
  }
  console.log(`\nDemo organisation "${ORG.name}" is ready. Sign in with any of these (password: ${PASSWORD}):`);
  for (const [name, email, role] of PEOPLE) console.log(`  ${email.padEnd(26)} ${name} (${role.replace('_', ' ')})`);
  await closeDb();
}

main().catch(async (e) => { console.error(e); await closeDb(); process.exit(1); });

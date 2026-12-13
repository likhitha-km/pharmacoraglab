/**
 * The demonstration accounts created by `npm run seed` (one person per role).
 * The sign-in page offers them as "Try a demo account" buttons, but only accounts that exist,
 * are active, have no two-step sign-in and still use the published demo password are listed.
 * On a real deployment none of them exist, so nothing is shown.
 */
import { many } from '../db/index.js';
import { checkPassword } from './session.js';

/** Hosted demo: accounts are seeded at startup, restored regularly, and cannot be locked by visitors. */
export const DEMO_MODE = process.env.DEMO_MODE === 'on';
export const isDemoAccount = (email) => DEMO_MODE && DEMO_PEOPLE_EMAILS().has(String(email || '').toLowerCase());
const DEMO_PEOPLE_EMAILS = () => new Set(DEMO_PEOPLE.map((p) => p[1]));
export const DEMO_PASSWORD = process.env.SEED_PASSWORD || 'Demo-Safety-2026';
export const DEMO_PEOPLE = [
  ['Asha Rao', 'admin@example.com', 'org_admin', 'Organisation admin'],
  ['Dr. Meera Iyer', 'lead@example.com', 'pv_lead', 'Safety lead'],
  ['Arjun Mehta', 'investigator@example.com', 'investigator', 'Investigator'],
  ['Dr. Kavya Nair', 'reviewer@example.com', 'medical_reviewer', 'Medical reviewer'],
  ['Rahul Verma', 'auditor@example.com', 'auditor', 'Auditor'],
  ['Priya Shah', 'viewer@example.com', 'viewer', 'Viewer'],
];

let cache = { at: 0, value: [] };

/** The demo accounts that can really sign in with the demo password (cached for 5 minutes). */
export async function demoAccounts() {
  if (Date.now() - cache.at < 5 * 60e3) return cache.value;
  const emails = DEMO_PEOPLE.map((p) => p[1]);
  const rows = await many(`SELECT email, password_hash FROM users
    WHERE email = ANY($1) AND status='active' AND NOT mfa_enabled AND (locked_until IS NULL OR locked_until < now())`, [emails]);
  const usable = new Set();
  for (const r of rows) if (await checkPassword(DEMO_PASSWORD, r.password_hash)) usable.add(r.email);
  const value = DEMO_PEOPLE.filter((p) => usable.has(p[1])).map(([, email, , role]) => ({ email, role }));
  cache = { at: Date.now(), value };
  return value;
}

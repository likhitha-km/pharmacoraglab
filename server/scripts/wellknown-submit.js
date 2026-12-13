// Ask the Wellknown agent index (https://wellknown.network) to list PharmacoRAG from its
// public A2A Agent Card. Run after deploying: PUBLIC_URL=https://your-host npm run wellknown:submit
// To claim the listing (verified mark): request a claim at https://wellknown.network/docs/claim
// with the "well_known_file" method and set WELLKNOWN_VERIFY_TOKEN to the token line it gives you;
// PharmacoRAG then serves it at /.well-known/wellknown-verify.txt.
import 'dotenv/config';

const publicUrl = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
if (!/^https:\/\//.test(publicUrl)) {
  console.error('Set PUBLIC_URL to the public https address of your PharmacoRAG deployment.');
  process.exit(1);
}
const cardUrl = `${publicUrl}/.well-known/agent-card.json`;
const card = await fetch(cardUrl).then((r) => (r.ok ? r.json() : null)).catch(() => null);
if (!card?.name) {
  console.error(`The Agent Card is not reachable at ${cardUrl}. Deploy first, then try again.`);
  process.exit(1);
}
const base = (process.env.WELLKNOWN_BASE || 'https://wellknown.network/api/v1').replace(/\/$/, '');
const res = await fetch(`${base}/submit`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(process.env.WELLKNOWN_API_KEY ? { Authorization: `Bearer ${process.env.WELLKNOWN_API_KEY}` } : {}) },
  body: JSON.stringify({ cardUrl }),
});
const body = await res.json().catch(() => ({}));
console.log(res.status, JSON.stringify(body, null, 2));
if (body.claimUrl) console.log(`\nClaim the listing to get a verified mark: ${body.claimUrl}`);

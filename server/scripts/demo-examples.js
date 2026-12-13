/**
 * Adds demo examples to a running PharmacoRAG: two briefs waiting in the review queue and
 * three watched questions, built from existing investigations through the normal API.
 *
 *   npm run demo:examples                          # http://localhost:4000
 *   npm run demo:examples -- --url https://host     # a hosted demo
 *   npm run demo:examples -- --new                  # create and run new investigations if there are none
 *
 * Needs the demo accounts (npm run seed, or DEMO_MODE=on). Safe to run again.
 */
import 'dotenv/config';
import { createDemoExamples } from '../src/demo/examples.js';

const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const base = (arg('--url') || process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '');
console.log(`Adding demo examples to ${base}…`);
createDemoExamples({ base, allowNew: process.argv.includes('--new') })
  .then((s) => console.log(`Done. Review queue +${s.review.length}${s.review.length ? ` (${s.review.join(', ')})` : ''}; watchlist +${s.watch.length}${s.watch.length ? ` (${s.watch.join(', ')})` : ''}.`))
  .catch((e) => { console.error(`Could not add examples: ${e.message}`); process.exit(1); });

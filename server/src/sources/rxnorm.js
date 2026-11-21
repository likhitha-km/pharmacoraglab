import { config } from '../config.js';
import { fetchJson } from '../lib/fetcher.js';

/** US National Library of Medicine drug dictionary (RxNorm). Free, no key. */
function distance(a, b) {
  a = a.toLowerCase(); b = b.toLowerCase();
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/**
 * Resolve a drug mention (brand, misspelling, ingredient) to ingredient names.
 * Returns null when nothing sufficiently close is found.
 */
export async function resolveIngredients(mention) {
  const term = String(mention || '').trim();
  if (term.length < 3) return null;
  const { data } = await fetchJson('rxnav', `${config.rxnavBase}/approximateTerm.json?term=${encodeURIComponent(term)}&maxEntries=5`, { cacheHours: 24 * 30 });
  const cands = (data?.approximateGroup?.candidate || []).filter((c) => c.name);
  if (!cands.length) return null;
  const best = cands
    .map((c) => {
      const first = c.name.split(/[\s,]+/)[0];
      const d = Math.min(distance(term, c.name), distance(term, first));
      return { ...c, closeness: 1 - d / Math.max(term.length, first.length) };
    })
    .sort((a, b) => b.closeness - a.closeness)[0];
  if (!best || best.closeness < 0.66) return null;
  const rel = await fetchJson('rxnav', `${config.rxnavBase}/rxcui/${best.rxcui}/related.json?tty=IN+MIN`, { cacheHours: 24 * 30 });
  const groups = rel.data?.relatedGroup?.conceptGroup || [];
  let names = groups.filter((g) => g.tty === 'IN').flatMap((g) => (g.conceptProperties || []).map((p) => p.name.toLowerCase()));
  if (!names.length) {
    const props = await fetchJson('rxnav', `${config.rxnavBase}/rxcui/${best.rxcui}/properties.json`, { cacheHours: 24 * 30 });
    const p = props.data?.properties;
    if (p && ['IN', 'PIN', 'MIN'].includes(p.tty)) names = [p.name.toLowerCase()];
  }
  if (!names.length) return null;
  return { ingredients: [...new Set(names)].slice(0, 4), rxcui: best.rxcui, matchedName: best.name };
}

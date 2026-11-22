import { z } from 'zod';
import * as pubmed from '../sources/pubmed.js';
import { SourceUnavailable } from '../lib/fetcher.js';
import { aiConfigured, chatJson, asData } from '../services/llm.js';
import { searchTerms, screenLiterature } from '../pipeline/evidence.js';
import { actionLog } from './team.js';

/**
 * Counter-evidence agent. After the main search, it plans extra searches aimed at evidence that
 * contradicts, limits or explains away the association, then sends anything new through the same
 * screening as all other literature. Bounded: at most 4 searches, 6 articles each, 6 added.
 * Its searches are recorded so automatic re-checks repeat exactly the same searches.
 */
const MAX_SEARCHES = 4;
const MAX_ADDED = 6;

/** Fixed searches that always run, so the agent works without automated writing. */
export const RULE_SEARCHES = [
  { why: 'other explanations for the reaction, such as other medicines or illnesses', extra: '(confounding[tiab] OR confounder*[tiab] OR "alternative cause*"[tiab] OR concomitant[tiab] OR "other drugs"[tiab])' },
  { why: 'studies that compared the risk with a group not taking the medicine', extra: '(("odds ratio"[tiab] OR "relative risk"[tiab] OR "hazard ratio"[tiab] OR "risk ratio"[tiab]) AND (cohort[tiab] OR case-control[tiab] OR "case control"[tiab]))' },
];

/** Free-text search words from the planner, limited to plain words. */
export const cleanTerms = (t) => String(t || '').replace(/[^\p{L}\p{N}\s\-*+'.]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);

/** "This search looks for studies that find no link…" → "studies that find no link…", trimmed at a word. */
export function plainWhy(why) {
  let w = String(why || '').trim().replace(/^(this|the) search (looks for|explores|finds|aims to find|checks)( whether)?\s*/i, '').replace(/[.,;:]+$/, '');
  w = w.charAt(0).toLowerCase() + w.slice(1);
  if (w.length > 90) w = `${w.slice(0, w.lastIndexOf(' ', 88))}…`;
  return w || 'evidence against the association';
}

const Plan = z.object({ searches: z.array(z.object({ terms: z.string().max(120), why: z.string().max(160) })).max(2) });

export async function counterEvidenceAgent({ plan, evidence, usage, orgId, reuse, onAction }) {
  const { actions, log } = actionLog(onAction);
  const { drugNames, phrases } = searchTerms(plan);
  const fromYear = Math.max(Number(String(plan.window.from).slice(0, 4)), 1990);
  const toYear = Number(String(plan.window.to).slice(0, 4));
  const base = pubmed.baseQuery({ drugNames, eventPhrases: phrases, fromYear, toYear });

  let searches;
  let planner = 'rules';
  if (reuse?.length) {
    searches = reuse.map((r) => ({ ...r, why: plainWhy(r.why) }));
    planner = 'repeated';
    log('Repeated earlier searches', 'Used exactly the same searches as the previous run, so any change reflects new evidence rather than new searching.');
  } else {
    searches = RULE_SEARCHES.map((r) => ({ why: r.why, query: `${base} AND ${r.extra}` }));
    if (aiConfigured()) {
      try {
        const found = evidence.filter((e) => e.sourceKind === 'literature').slice(0, 12).map((e) => `- ${asData(e.title, 160)}`).join('\n');
        const { data } = await chatJson({
          tier: 'fast', name: 'counter_plan', usage, maxTokens: 400, schema: Plan,
          system: 'You help a drug-safety investigation look for evidence AGAINST an association, so the assessment is balanced. Propose up to 2 literature searches that could find studies showing no association, a smaller effect, a different explanation (other medicines, underlying illness, genetics), or limits to who is affected. "terms" are plain search words (no quotes or operators), added to a search that already includes the medicine and the reaction. "why" is a short lower-case phrase (under 12 words) naming what the search looks for, e.g. "studies in patients without the HLA-B*1502 gene". Do not start with "this search".',
          user: `Question: ${asData(plan.question, 400)}\nMedicine: ${drugNames.join(', ')}\nReaction: ${phrases.slice(0, 4).join(', ') || 'any reported reaction'}\nStudies already found:\n${found || '- none'}`,
        });
        for (const s of data.searches) {
          const terms = cleanTerms(s.terms);
          if (terms.length >= 3) searches.push({ why: plainWhy(s.why), terms, query: `${base} AND (${terms})` });
        }
        planner = 'assisted';
      } catch { /* fixed searches only */ }
    }
    log('Planned searches', `${searches.length} searches: ${searches.map((s) => s.why).join('; ')}.`);
  }

  const known = new Set(evidence.filter((e) => e.sourceKind === 'literature').map((e) => String(e.externalId)));
  const seen = new Map();
  const whyFor = new Map();
  let reached = 0;
  for (const s of searches.slice(0, MAX_SEARCHES)) {
    try {
      const res = await pubmed.searchArticles(s.query, 6);
      reached++;
      const fresh = res.records.filter((r) => !known.has(String(r.pmid)) && !seen.has(String(r.pmid)));
      for (const r of fresh) { seen.set(String(r.pmid), { r, lanes: new Set(['challenge']), url: pubmed.articleUrl(r) }); whyFor.set(String(r.pmid), s.why); }
      log('Searched the literature', `Looking for ${s.why}: ${res.hitCount.toLocaleString('en-US')} articles match, ${fresh.length} not already found.`);
    } catch (e) {
      log('Search not completed', `Looking for ${s.why}: the literature service did not respond.`);
      if (!(e instanceof SourceUnavailable)) console.warn('[counter-evidence]', e.message);
    }
  }
  const record = searches.map(({ why, terms, query }) => ({ why, terms: terms || null, query }));
  if (!seen.size) return { items: [], excluded: [], actions, searches: record, planner, reached };

  const { items, excluded } = await screenLiterature(plan, { orgId, onProgress: () => {} }, seen, 'PubMed', { maxItems: MAX_ADDED, keepChallenge: MAX_ADDED });
  for (const it of items) {
    it.retrievalReason = `found by the counter-evidence agent looking for ${whyFor.get(String(it.externalId)) || 'evidence against the association'}`;
    it.metadata = { ...it.metadata, foundBy: 'Counter-evidence agent' };
  }
  log('Screened new articles', `${items.length} added for weighing; ${excluded.length} set aside, each with a reason.`);
  return { items, excluded, actions, searches: record, planner, reached };
}

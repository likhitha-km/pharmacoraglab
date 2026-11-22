import * as pubmed from '../sources/pubmed.js';
import { SourceUnavailable } from '../lib/fetcher.js';
import { searchTerms } from '../pipeline/evidence.js';
import { actionLog } from './team.js';

/**
 * Full-text reader. For the most relevant selected studies that are free to read in PubMed Central,
 * it reads the whole article and adds the most relevant results paragraph to the evidence passage,
 * so the assessor, writer and fact-checker work from more than the abstract. Deterministic: the same
 * article always yields the same paragraph. Bounded: at most 3 articles per run.
 */
const MAX_ARTICLES = 3;
const SKIP = /method|introduction|background|reference|acknowledg|funding|conflict|abbreviation|author|supplement/i;

export function bestParagraph(paragraphs, { drugNames, phrases }) {
  const words = [...new Set(phrases.flatMap((p) => p.split(/[\s-]+/)).filter((w) => w.length > 4))];
  let best = null;
  for (const p of paragraphs) {
    const t = p.text.toLowerCase();
    const drug = drugNames.some((d) => t.includes(d));
    const reaction = phrases.some((ph) => t.includes(ph)) || words.filter((w) => t.includes(w)).length >= 2;
    if (!drug || !reaction) continue;
    let score = 6;
    score += Math.min((p.text.match(/\d+(\.\d+)?\s?%|\b\d+\b/g) || []).length, 4);
    if (/result|finding|outcome/i.test(p.section)) score += 3;
    else if (/discussion|conclusion/i.test(p.section)) score += 1;
    if (SKIP.test(p.section)) score -= 6;
    if (!best || score > best.score) best = { ...p, score };
  }
  if (!best || best.score < 4) return null;
  let text = best.text;
  if (text.length > 900) {
    const idx = Math.max(0, phrases.map((ph) => text.toLowerCase().indexOf(ph)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0);
    const start = Math.max(0, idx - 300);
    text = `${start > 0 ? '… ' : ''}${text.slice(start, start + 860).trim()}${start + 860 < best.text.length ? ' …' : ''}`;
  }
  return { section: best.section || 'Main text', text };
}

export async function fullTextReaderAgent({ plan, evidence, onAction }) {
  const { actions, log } = actionLog(onAction);
  const terms = searchTerms(plan);
  const candidates = evidence.filter((e) => e.sourceKind === 'literature' && e.included !== false && e.metadata?.pmcid)
    .sort((a, b) => (b.relevance || 0) - (a.relevance || 0)).slice(0, MAX_ARTICLES);
  if (!candidates.length) {
    log('Nothing to read', 'None of the selected studies has free full text in PubMed Central; their abstracts are used.');
    return { read: 0, actions, articles: [] };
  }
  const articles = [];
  for (const it of candidates) {
    const short = it.title.length > 70 ? `${it.title.slice(0, 68)}…` : it.title;
    try {
      const paragraphs = await pubmed.fetchFullText(it.metadata.pmcid);
      if (!paragraphs.length) { log('Full text not available', `${short}: only the abstract could be read.`); continue; }
      const best = bestParagraph(paragraphs, terms);
      if (!best) { log('No more detail found', `${short}: read ${paragraphs.length} paragraphs; none added detail about the medicine and the reaction.`); continue; }
      it.passage = `${it.passage}\n\nFrom the full text (${best.section}): ${best.text}`;
      it.passageStart = null;
      it.retrievalReason = `${it.retrievalReason ? `${it.retrievalReason}; ` : ''}full text read`;
      it.metadata = { ...it.metadata, fullText: { pmcid: it.metadata.pmcid, section: best.section, url: pubmed.pmcUrl(it.metadata.pmcid) } };
      articles.push(it.metadata.pmcid);
      log('Read full text', `${short}: added a passage from “${best.section}”.`);
    } catch (e) {
      log('Full text not reached', `${short}: the library did not respond; the abstract is used.`);
      if (!(e instanceof SourceUnavailable)) console.warn('[full-text]', e.message);
    }
  }
  return { read: articles.length, actions, articles };
}

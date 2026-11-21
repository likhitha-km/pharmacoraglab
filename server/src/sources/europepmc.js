import { config } from '../config.js';
import { fetchJson } from '../lib/fetcher.js';

/** Europe PMC (includes all of PubMed/MEDLINE). Free public access, no key. */
const esc = (s) => String(s).replace(/["\\]/g, '').trim();

export async function search(query, { pageSize = 20 } = {}) {
  const u = `${config.europePmcBase}/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=${pageSize}`;
  const { data, fetchedAt } = await fetchJson('europepmc', u, { timeoutMs: 25000 });
  return { hitCount: data?.hitCount || 0, results: data?.resultList?.result || [], fetchedAt };
}

export function buildQueries({ drugNames, eventPhrases, fromYear, toYear, india = false }) {
  const drugQ = `(${drugNames.map((d) => `TITLE_ABS:"${esc(d)}"`).join(' OR ')})`;
  const evQ = eventPhrases.length ? ` AND (${eventPhrases.slice(0, 8).map((e) => `TITLE_ABS:"${esc(e)}"`).join(' OR ')})` : ' AND (TITLE_ABS:"adverse" OR TITLE_ABS:"toxicity" OR TITLE_ABS:"safety")';
  const years = ` AND PUB_YEAR:[${fromYear} TO ${toYear}]`;
  const baseQ = `${drugQ}${evQ}${years} AND (SRC:MED OR SRC:PMC OR SRC:PPR)`;
  const qs = [
    { lane: 'support', label: 'Articles on the drug and the reaction', query: baseQ, pageSize: 20 },
    { lane: 'challenge', label: 'Articles reporting no or weaker association', pageSize: 12,
      query: `${baseQ} AND (ABSTRACT:"no association" OR ABSTRACT:"not associated" OR ABSTRACT:"no increased risk" OR ABSTRACT:"no significant" OR ABSTRACT:"not significantly" OR ABSTRACT:"did not increase" OR ABSTRACT:"similar risk" OR ABSTRACT:"comparable risk")` },
    { lane: 'design', label: 'Larger studies and reviews', pageSize: 10,
      query: `${baseQ} AND (PUB_TYPE:"Meta-Analysis" OR PUB_TYPE:"systematic-review" OR PUB_TYPE:"Review" OR TITLE_ABS:"cohort" OR TITLE_ABS:"case-control" OR PUB_TYPE:"Randomized Controlled Trial")` },
  ];
  if (india) qs.push({ lane: 'india', label: 'Studies from India', pageSize: 10, query: `${baseQ} AND (TITLE_ABS:"India" OR TITLE_ABS:"Indian" OR AFF:"India")` });
  return qs;
}

export function articleUrl(r) {
  if (r.pmid) return `https://europepmc.org/article/MED/${r.pmid}`;
  if (r.pmcid) return `https://europepmc.org/article/PMC/${r.pmcid}`;
  if (r.doi) return `https://doi.org/${r.doi}`;
  return `https://europepmc.org/article/${r.source}/${r.id}`;
}

export function isRetracted(r) {
  const types = (r.pubTypeList?.pubType || []).map((t) => String(t).toLowerCase());
  return types.some((t) => t.includes('retracted publication') || t === 'retraction of publication') || /^retracted:/i.test(r.title || '');
}

/** Classify study design from publication types and wording — deterministic. */
export function studyDesign(r) {
  const types = (r.pubTypeList?.pubType || []).map((t) => String(t).toLowerCase()).join(' | ');
  const text = `${r.title || ''} ${r.abstractText || ''}`.toLowerCase();
  if (/meta-analysis|systematic/.test(types) || /\bmeta-analys|systematic review/.test(text)) return { design: 'Systematic review or meta-analysis', tier: 'higher' };
  if (/randomi[sz]ed controlled trial|clinical trial/.test(types) || /\brandomi[sz]ed\b/.test(text)) return { design: 'Clinical trial', tier: 'higher' };
  if (/\b(cohort|case-control|case control|population-based|nationwide|registry|retrospective study|prospective study|nested)\b/.test(text)) return { design: 'Observational study', tier: 'moderate' };
  if (/\b(faers|vigibase|eudravigilance|spontaneous report|disproportionality|pharmacovigilance database|adverse event reporting system)\b/.test(text)) return { design: 'Analysis of reported cases', tier: 'moderate' };
  if (/\b(mice|mouse|rats?|in vitro|cell line|zebrafish|animal model)\b/.test(text)) return { design: 'Laboratory or animal study', tier: 'lower' };
  if (/case-study|case report/.test(types) || /\b(case report|we report a case|we describe a|a case of|case series)\b/.test(text)) return { design: 'Case report or case series', tier: 'lower' };
  if (/review/.test(types)) return { design: 'Narrative review', tier: 'moderate' };
  return { design: 'Other article', tier: 'lower' };
}

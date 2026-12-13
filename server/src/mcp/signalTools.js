import * as fda from '../sources/openfda.js';
import * as pubmed from '../sources/pubmed.js';
import { resolveDrug, validateEvents, describePlan } from '../pipeline/plan.js';
import { gatherCases } from '../pipeline/cases.js';
import { analyse, disproportionality, METHOD_VERSION } from '../pipeline/analytics.js';
import { regulatoryActionsFor } from '../pipeline/evidence.js';
import { RULE_SEARCHES } from '../agents/counterEvidence.js';
import { reproduceFigures } from '../agents/reproducibility.js';
import { INDIA_REGULATORY } from '../data/india_regulatory.js';
import { displayName } from '../data/terminology.js';
import { badRequest } from '../lib/util.js';

/**
 * Public pharmacovigilance tools for other AI agents (exposed through MCP and A2A).
 * They use only public sources and the same tested methods as the investigation pipeline:
 * figures are calculated by code, never by a language model, and every answer carries
 * its method, inputs and the caveats a safety professional needs.
 */
export const CAVEATS = [
  'Spontaneous reports are unverified and cannot show that a medicine causes a reaction.',
  'A disproportionality ratio flags a pattern worth reviewing; it is not a measure of risk in patients.',
  'Counts include reports where the medicine was suspected and where it was only taken alongside.',
  'Not medical advice. Findings need review by a qualified safety professional.',
];

const today = () => new Date().toISOString().slice(0, 10);

function windowOf({ from_year: fromYear, to_year: toYear }) {
  return {
    from: fromYear ? `${fromYear}-01-01` : '2004-01-01',
    to: toYear ? `${toYear}-12-31` : today(),
  };
}

/** A minimal plan (no language model) so results are reproducible for agents. */
export async function quickPlan({ medicine, reaction, country, from_year, to_year, comparator }) {
  if (!medicine) throw badRequest('Name the medicine.');
  const drug = await resolveDrug(medicine);
  const plan = {
    question: `${medicine}${reaction ? ` and ${reaction}` : ''}`,
    interpretedBy: 'agent-tool',
    drugs: [drug],
    comparators: comparator ? [await resolveDrug(comparator)] : [],
    events: [],
    population: [],
    geography: country ? String(country).toUpperCase().slice(0, 2) : 'all',
    window: windowOf({ from_year, to_year }),
    sources: { cases: true, literature: true, labels: true, regulatory: true, organisation: false },
    clarifications: [],
  };
  if (reaction) plan.events = await validateEvents(drug, [{ phrase: reaction, candidate_terms: [] }], plan);
  plan.summary = describePlan(plan);
  return plan;
}

export async function resolveMedicine({ name }) {
  const d = await resolveDrug(name);
  return { mention: name, ingredients: d.ingredients, name: displayName(d.name), recognised: d.resolved, matchedBy: d.matchedBy, note: d.note || null, rxcui: d.rxcui || null };
}

export async function mapReactionTerms({ medicine, reaction }) {
  const plan = await quickPlan({ medicine, reaction });
  const ev = plan.events[0];
  return {
    medicine: displayName(plan.drugs[0].name),
    reaction,
    reportedTerms: ev?.termCounts || [],
    candidateTermsNotReported: ev?.notReported || [],
    validatedAgainstFda: !!ev?.validated,
    note: 'Terms are MedDRA preferred terms as they appear in FDA adverse event reports for this medicine, with the number of reports for each.',
  };
}

const pick = (metrics, key) => metrics.find((m) => m.key === key) || null;
const brief = (m) => (m ? { label: m.label, value: m.value, display: m.display, method: m.method, explanation: m.explanation, inputs: m.inputs, suppressed: !!m.suppressed } : null);

/** Full screen of FDA reports for a medicine–reaction pair, with optional independent re-calculation. */
export async function screenSignal(args, { reproduce = false } = {}) {
  const plan = await quickPlan(args);
  if (args.reaction && !plan.events[0]?.terms?.length) {
    return { scope: plan.summary, found: false, message: `No FDA reports of "${args.reaction}" were found for ${displayName(plan.drugs[0].name)}. Try a different description of the reaction (use map_reaction_terms).`, caveats: CAVEATS };
  }
  const cohort = await gatherCases(plan, {});
  if (!cohort.fda?.available) return { scope: plan.summary, found: false, message: 'The FDA adverse event database could not be reached. Try again shortly.', caveats: CAVEATS };
  const analysis = analyse(plan, cohort, regulatoryActionsFor(plan));
  const sp = analysis.screening.primary;
  const out = {
    scope: plan.summary,
    found: true,
    medicine: displayName(plan.drugs[0].name),
    reactionTerms: plan.events.flatMap((e) => e.terms),
    database: { source: 'FDA Adverse Event Reporting System (openFDA)', retrievedAt: cohort.fda.fetchedAt, lastUpdated: cohort.fda.databaseUpdated },
    figures: {
      reports: brief(pick(analysis.metrics, 'pair_reports')),
      allReportsForMedicine: brief(pick(analysis.metrics, 'drug_reports')),
      share: brief(pick(analysis.metrics, 'share')),
      reportingOddsRatio: brief(pick(analysis.metrics, 'ror')),
      proportionalReportingRatio: brief(pick(analysis.metrics, 'prr')),
      serious: brief(pick(analysis.metrics, 'serious')),
      fatal: brief(pick(analysis.metrics, 'deaths')),
      trend: brief(pick(analysis.metrics, 'trend')),
      comparators: (analysis.tables.comparators || []).map((c) => ({ name: c.name, reports: c.pairReports, ror: c.valid ? c.ror : null, rorRange: c.valid ? [c.rorLow, c.rorHigh] : null, note: c.valid ? null : c.reason })),
    },
    screening: sp ? {
      table2x2: { a: sp.a, b: sp.b, c: sp.c, d: sp.d },
      rorAboveOne: !!sp.rorScreen,
      evansCriteria: !!sp.evansScreen,
      note: sp.valid ? 'ROR screen: lower 95% bound above 1. Evans criteria: PRR ≥ 2, chi-squared ≥ 4, at least 3 reports.' : sp.reason,
    } : null,
    dataQuality: analysis.quality.flags.map((f) => f.text),
    regulatoryActions: regulatoryActionsFor(plan),
    methodVersion: METHOD_VERSION,
    caveats: CAVEATS,
  };
  if (reproduce) out.independentCheck = await reproduceFigures(analysis.metrics);
  return out;
}

export function computeDisproportionality({ a, drug_total, event_total, all_total }) {
  const r = disproportionality(a, drug_total, event_total, all_total);
  return { ...r, methodVersion: METHOD_VERSION, caveats: CAVEATS.slice(0, 2) };
}

export async function searchLiterature({ medicine, reaction, focus = 'all', from_year, limit = 6 }) {
  const plan = await quickPlan({ medicine, reaction, from_year });
  const drugNames = [...new Set([...(plan.drugs[0].ingredients || []), plan.drugs[0].name].map((s) => s.toLowerCase()).filter((s) => !s.includes('+')))];
  const eventPhrases = reaction ? [reaction.toLowerCase(), ...plan.events.flatMap((e) => e.terms).slice(0, 4).map((t) => t.toLowerCase())] : [];
  const base = pubmed.baseQuery({ drugNames, eventPhrases: [...new Set(eventPhrases)], fromYear: from_year || 1990, toYear: new Date().getFullYear() });
  const searches = focus === 'counter'
    ? RULE_SEARCHES.map((s) => ({ why: s.why, query: `(${base}) AND ${s.extra}` }))
    : [{ why: 'studies on the medicine and the reaction', query: base }];
  const n = Math.max(1, Math.min(Number(limit) || 6, 10));
  const seen = new Set();
  const articles = [];
  let hits = 0;
  for (const s of searches) {
    const res = await pubmed.searchArticles(s.query, n);
    hits += res.hitCount || 0;
    for (const a of res.records) {
      if (seen.has(a.pmid) || articles.length >= n) continue;
      seen.add(a.pmid);
      articles.push({ pmid: a.pmid, title: a.title, journal: a.journalInfo?.journal?.title || null, year: a.pubYear || null, authors: a.authorString,
        publicationTypes: a.pubTypeList?.pubType || [], url: pubmed.articleUrl(a), abstract: String(a.abstractText || '').slice(0, 900), foundBy: s.why });
    }
  }
  return { focus, query: searches.map((s) => s.query), matching: hits, articles,
    note: focus === 'counter' ? 'Searches aimed at evidence that contradicts, limits or explains away the association (confounding, controlled comparisons).' : 'Most recent matching PubMed articles. Screen them before relying on them.' };
}

export async function labelWarnings({ medicine, reaction }) {
  const drug = await resolveDrug(medicine);
  const { results, fetchedAt } = await fda.labels(drug, 1);
  const lab = results[0];
  if (!lab) return { medicine: displayName(drug.name), found: false, message: 'No current US product label was found (the medicine may not be approved in the US).' };
  const words = reaction ? String(reaction).toLowerCase().split(/\W+/).filter((w) => w.length > 3) : [];
  const sections = [];
  for (const [key, title] of fda.LABEL_SECTIONS) {
    const text = Array.isArray(lab[key]) ? lab[key].join(' ') : null;
    if (!text) continue;
    const lower = text.toLowerCase();
    const mentions = words.length ? words.filter((w) => lower.includes(w)) : [];
    const at = mentions.length ? Math.max(0, lower.indexOf(mentions[0]) - 300) : 0;
    sections.push({ section: title, mentionsReaction: mentions.length > 0, excerpt: text.slice(at, at + 900) });
  }
  return {
    medicine: displayName(drug.name), found: true, effective: lab.effective_time || null, setId: lab.set_id || null,
    url: lab.set_id ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${lab.set_id}` : null,
    reactionInLabel: words.length ? sections.some((s) => s.mentionsReaction) : null, sections, retrievedAt: fetchedAt,
  };
}

export async function indiaRegulatoryActions({ medicine }) {
  const drug = await resolveDrug(medicine);
  const names = new Set([...(drug.ingredients || []), drug.name].map((s) => s.toLowerCase()));
  const actions = INDIA_REGULATORY.filter((r) => r.drugs.some((d) => names.has(d.toLowerCase())))
    .map((r) => ({ id: r.id, authority: r.authority, action: r.action, date: r.date, title: r.title, summary: r.text, populations: r.populations, url: r.url }));
  return { medicine: displayName(drug.name), actions,
    note: actions.length ? 'Curated from public CDSCO/PvPI and WHO notices; check the linked official site before relying on it.' : 'No recorded CDSCO/PvPI action or WHO alert for this medicine in the curated list.' };
}

import { config } from '../config.js';
import { fetchJson } from '../lib/fetcher.js';

/**
 * FDA public adverse event reports (FAERS, via openFDA) and US product labels.
 * Public domain data; FDA requires the reporting caveats shown with results.
 */
const base = () => config.openfda.base;
const keyParam = () => (config.openfda.apiKey ? `&api_key=${encodeURIComponent(config.openfda.apiKey)}` : '');
const clean = (s) => String(s).toUpperCase().replace(/["\\]/g, '').trim();

export const SEX = { 0: 'Unknown', 1: 'Male', 2: 'Female' };
export const OUTCOME = { 1: 'Recovered', 2: 'Recovering', 3: 'Not recovered', 4: 'Recovered with lasting effects', 5: 'Fatal', 6: 'Unknown' };
export const REPORTER = { 1: 'Physician', 2: 'Pharmacist', 3: 'Other health professional', 4: 'Lawyer', 5: 'Consumer or non-health professional' };
export const ACTION = { 1: 'Medicine stopped', 2: 'Dose reduced', 3: 'Dose increased', 4: 'Dose not changed', 5: 'Unknown', 6: 'Not applicable' };
export const RECHALLENGE = { 1: 'Reaction came back', 2: 'Reaction did not come back', 3: 'Unknown' };
const AGE_UNIT_YEARS = { 800: 10, 801: 1, 802: 1 / 12, 803: 1 / 52, 804: 1 / 365, 805: 1 / 8760 };

export function drugClause(drug) {
  const ings = (drug.ingredients?.length ? drug.ingredients : [drug.name]).map(clean);
  const parts = ings.map((n) => `(patient.drug.openfda.generic_name:"${n}" OR patient.drug.medicinalproduct:"${n}" OR patient.drug.activesubstance.activesubstancename:"${n}")`);
  return parts.length > 1 ? `(${parts.join(' AND ')})` : parts[0];
}

export function eventClause(terms) {
  if (!terms?.length) return null;
  return `(${terms.map((t) => `patient.reaction.reactionmeddrapt.exact:"${clean(t)}"`).join(' OR ')})`;
}

export function contextClauses(plan) {
  const parts = [];
  const from = (plan.window?.from || '2004-01-01').replace(/-/g, '');
  const to = (plan.window?.to || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  parts.push(`receivedate:[${from} TO ${to}]`);
  if (plan.geography && plan.geography !== 'all') parts.push(`occurcountry:"${clean(plan.geography)}"`);
  const pop = plan.population || [];
  if (pop.includes('children')) parts.push('patient.patientonsetage:[0 TO 17] AND patient.patientonsetageunit:801');
  if (pop.includes('elderly')) parts.push('patient.patientonsetage:[65 TO 120] AND patient.patientonsetageunit:801');
  if (pop.includes('women')) parts.push('patient.patientsex:2');
  if (pop.includes('men')) parts.push('patient.patientsex:1');
  return parts;
}

const join = (...parts) => parts.flat().filter(Boolean).join(' AND ');

function url(path, search, extra = '') {
  return `${base()}${path}?search=${encodeURIComponent(search)}${extra}${keyParam()}`;
}

/** Number of reports matching a search (0 when none). */
export async function total(search) {
  const { data, fetchedAt } = await fetchJson('openfda', url('/drug/event.json', search, '&limit=1'), { emptyOn404: true });
  return { value: data?.meta?.results?.total || 0, fetchedAt, lastUpdated: data?.meta?.last_updated || null };
}

/** Grouped counts. Without a key openFDA allows at most 100 groups; dates are never limited. */
export async function count(search, field, limit = 100) {
  const max = config.openfda.apiKey ? 1000 : 100;
  const lim = field === 'receivedate' ? '' : `&limit=${Math.min(limit || 100, max)}`;
  const { data } = await fetchJson('openfda', url('/drug/event.json', search, `&count=${encodeURIComponent(field)}${lim}`), { emptyOn404: true });
  return data?.results || [];
}

export async function totalAll(plan) {
  const s = join(contextClauses(plan));
  return total(s);
}

export async function reports(search, limit = 100) {
  const { data } = await fetchJson('openfda', url('/drug/event.json', search, `&limit=${limit}&sort=receivedate:desc`), { emptyOn404: true });
  return data?.results || [];
}

/** Turn a raw report into a de-identified, plain-language case summary. */
export function summariseReport(r, drug, eventTerms) {
  const ings = (drug.ingredients?.length ? drug.ingredients : [drug.name]).map(clean);
  const p = r.patient || {};
  const drugs = p.drug || [];
  const mine = drugs.filter((d) => {
    const names = [d.medicinalproduct, d.activesubstance?.activesubstancename, ...(d.openfda?.generic_name || [])].filter(Boolean).map(clean);
    return names.some((n) => ings.some((i) => n.includes(i)));
  });
  const role = mine.some((d) => d.drugcharacterization === '1') ? 'Suspected'
    : mine.some((d) => d.drugcharacterization === '3') ? 'Interacting' : mine.length ? 'Concomitant' : 'Unclear';
  const unit = AGE_UNIT_YEARS[Number(p.patientonsetageunit)];
  const age = p.patientonsetage && unit ? Math.round(Number(p.patientonsetage) * unit * 10) / 10 : null;
  const reactions = (p.reaction || []).map((x) => ({ term: x.reactionmeddrapt, outcome: OUTCOME[x.reactionoutcome] || 'Not stated' }));
  const set = new Set((eventTerms || []).map(clean));
  const matched = reactions.filter((x) => set.has(clean(x.term || '')));
  const seriousness = [];
  if (r.seriousnessdeath === '1') seriousness.push('Death');
  if (r.seriousnesslifethreatening === '1') seriousness.push('Life-threatening');
  if (r.seriousnesshospitalization === '1') seriousness.push('Hospitalisation');
  if (r.seriousnessdisabling === '1') seriousness.push('Disability');
  if (r.seriousnesscongenitalanomali === '1') seriousness.push('Birth defect');
  if (r.seriousnessother === '1') seriousness.push('Other medically important');
  const action = mine.map((d) => ACTION[d.actiondrug]).find((x) => x && x !== 'Unknown') || null;
  const rechallenge = mine.map((d) => RECHALLENGE[d.drugrecurreadministration]).find(Boolean) || null;
  const toDate = (s) => (s && s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);
  return {
    id: r.safetyreportid,
    version: r.safetyreportversion || null,
    received: toDate(r.receivedate),
    country: r.occurcountry || r.primarysourcecountry || null,
    serious: r.serious === '1',
    seriousness,
    sex: SEX[p.patientsex] || null,
    age,
    reporter: REPORTER[r.primarysource?.qualification] || null,
    role,
    otherMedicines: Math.max(0, drugs.length - mine.length),
    reactions: reactions.slice(0, 12),
    matchedReactions: matched.map((x) => x.term),
    fatal: r.seriousnessdeath === '1' || matched.some((x) => x.outcome === 'Fatal'),
    action,
    rechallenge,
    hasEarlierVersions: r.duplicate === '1',
    companyNumber: r.companynumb || null,
    sender: r.sender?.senderorganization || null,
    literatureRef: r.primarysource?.literaturereference ? String(r.primarysource.literaturereference).slice(0, 300) : null,
  };
}

/** Most recent US product labels for an ingredient (from DailyMed via openFDA). */
export async function labels(drug, limit = 3) {
  const ings = (drug.ingredients?.length ? drug.ingredients : [drug.name]).map(clean);
  const s = ings.map((n) => `openfda.generic_name:"${n}"`).join(' AND ');
  const { data, fetchedAt } = await fetchJson('openfda', `${base()}/drug/label.json?search=${encodeURIComponent(s)}&limit=${limit}&sort=effective_time:desc${keyParam()}`, { emptyOn404: true });
  return { results: data?.results || [], fetchedAt };
}

export const LABEL_SECTIONS = [
  ['boxed_warning', 'Boxed warning'],
  ['warnings_and_cautions', 'Warnings and precautions'],
  ['warnings', 'Warnings'],
  ['contraindications', 'Contraindications'],
  ['adverse_reactions', 'Adverse reactions'],
  ['use_in_specific_populations', 'Use in specific populations'],
  ['pregnancy', 'Pregnancy'],
  ['pediatric_use', 'Use in children'],
  ['geriatric_use', 'Use in older adults'],
];

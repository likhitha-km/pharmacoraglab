import * as fda from '../sources/openfda.js';
import { SourceUnavailable } from '../lib/fetcher.js';
import { many } from '../db/index.js';
import { limiter, titleCase } from '../lib/util.js';

/**
 * Gathers structured case information. Only fixed, parameterised queries are
 * used — no generated queries. Returns everything needed by analytics.
 */
export function allEventTerms(plan) {
  return [...new Set(plan.events.flatMap((e) => e.terms))];
}

export async function gatherCases(plan, { orgId, onProgress = () => {} } = {}) {
  const out = { fda: null, org: null, coverage: [] };
  const drug = plan.drugs[0];
  if (!drug) return out;

  if (plan.sources.cases !== false) {
    const terms = allEventTerms(plan);
    const ctx = fda.contextClauses(plan);
    const dClause = fda.drugClause(drug);
    const eClause = fda.eventClause(terms);
    const join = (...p) => p.flat().filter(Boolean).join(' AND ');
    const searches = {
      pair: join(dClause, eClause, ctx),
      drug: join(dClause, ctx),
      event: eClause ? join(eClause, ctx) : null,
      all: join(ctx),
    };
    const lim = limiter(4);
    const safe = (fn, fallback) => lim(() => fn().catch((e) => { if (e instanceof SourceUnavailable) throw e; return fallback; }));
    try {
      onProgress('Counting reports in the FDA adverse event reporting system');
      const [pair, drugT, eventT, allT] = await Promise.all([
        safe(() => fda.total(searches.pair), { value: 0 }),
        safe(() => fda.total(searches.drug), { value: 0 }),
        searches.event ? safe(() => fda.total(searches.event), { value: 0 }) : Promise.resolve({ value: 0 }),
        safe(() => fda.total(searches.all), { value: 0 }),
      ]);
      onProgress(`${pair.value.toLocaleString('en-US')} matching reports found; looking at patterns`);
      const c = (s, field, limit = 100) => safe(() => fda.count(s, field, limit), []);
      const [trendPair, trendDrug, serious, death, hospitalisation, lifeThreatening, disabling, sex, countries, reporters, coReported, drugTopReactions, rawSample] = await Promise.all([
        c(searches.pair, 'receivedate', 1000),
        searches.event ? c(searches.drug, 'receivedate', 1000) : Promise.resolve([]),
        c(searches.pair, 'serious'),
        c(searches.pair, 'seriousnessdeath'),
        c(searches.pair, 'seriousnesshospitalization'),
        c(searches.pair, 'seriousnesslifethreatening'),
        c(searches.pair, 'seriousnessdisabling'),
        c(searches.pair, 'patient.patientsex'),
        c(searches.pair, 'occurcountry.exact', 50),
        c(searches.pair, 'primarysource.qualification'),
        c(searches.pair, 'patient.reaction.reactionmeddrapt.exact', 30),
        c(searches.drug, 'patient.reaction.reactionmeddrapt.exact', 30),
        safe(() => fda.reports(searches.pair, 100), []),
      ]);
      const comparators = [];
      for (const cmp of plan.comparators || []) {
        const cd = fda.drugClause(cmp);
        const [cp, ct] = await Promise.all([
          safe(() => fda.total(join(cd, eClause, ctx)), { value: 0 }),
          safe(() => fda.total(join(cd, ctx)), { value: 0 }),
        ]);
        comparators.push({ name: titleCase(cmp.name), pairTotal: cp.value, drugTotal: ct.value });
      }
      out.fda = {
        available: true,
        hasEvents: !!eClause,
        searches,
        fetchedAt: pair.fetchedAt || new Date().toISOString(),
        databaseUpdated: pair.lastUpdated || null,
        pairTotal: pair.value,
        drugTotal: drugT.value,
        eventTotal: eClause ? eventT.value : pair.value,
        allTotal: allT.value,
        trendPair,
        trendDrug: eClause ? trendDrug : trendPair,
        counts: { serious, death, hospitalisation, lifeThreatening, disabling, sex, countries, reporters, coReported, drugTopReactions },
        sample: rawSample.map((r) => fda.summariseReport(r, drug, terms)),
        comparators,
      };
      out.coverage.push({ source: 'FDA adverse event reports', status: 'searched', detail: `${pair.value.toLocaleString('en-US')} matching reports; database updated ${pair.lastUpdated || 'recently'}` });
    } catch (e) {
      out.fda = { available: false };
      out.coverage.push({ source: 'FDA adverse event reports', status: 'unavailable', detail: 'Could not be reached during this run. Case counts are missing and the brief says so.' });
    }
  } else {
    out.coverage.push({ source: 'FDA adverse event reports', status: 'not selected', detail: 'Excluded from this investigation by choice.' });
  }

  // Organisation-uploaded cases (tenant-scoped).
  if (plan.sources.organisation !== false && orgId) {
    const ings = drug.ingredients?.length ? drug.ingredients : [drug.name];
    const terms = allEventTerms(plan).map((t) => t.toLowerCase());
    const params = [orgId, JSON.stringify(ings.map((i) => i.toLowerCase()))];
    let where = `r.org_id = $1 AND d.status = 'active' AND r.duplicate_of IS NULL AND $2::jsonb ? r.drug_norm`;
    if (terms.length) { params.push(JSON.stringify(terms)); where += ` AND $3::jsonb ? r.reaction_norm`; }
    const rows = await many(`SELECT r.serious, r.outcome, r.sex, r.age, r.country, r.event_date, r.report_date, r.drug_start_date, d.name AS dataset
      FROM case_records r JOIN case_datasets d ON d.id = r.dataset_id WHERE ${where}`, params);
    if (rows.length) {
      out.org = {
        total: rows.length,
        serious: rows.filter((r) => r.serious).length,
        fatal: rows.filter((r) => /fatal|death|died/i.test(r.outcome || '')).length,
        datasets: [...new Set(rows.map((r) => r.dataset))],
        byYear: Object.entries(rows.reduce((m, r) => {
          const y = (r.report_date || r.event_date) ? new Date(r.report_date || r.event_date).getFullYear() : 'Unknown';
          m[y] = (m[y] || 0) + 1; return m;
        }, {})).map(([year, count]) => ({ year, count })),
        onset: timeToOnset(rows),
      };
      out.coverage.push({ source: 'Your organisation’s case data', status: 'searched', detail: `${rows.length} matching cases in ${out.org.datasets.length} dataset(s)` });
    } else {
      out.coverage.push({ source: 'Your organisation’s case data', status: 'searched', detail: 'No matching cases in uploaded datasets' });
    }
  }
  return out;
}


/**
 * Time from starting the medicine to the reaction, from cases that record both dates.
 * Only real dates are used; cases without both are counted as "not recorded".
 */
export const ONSET_BANDS = [
  ['Same day or next day', 0, 1], ['2 to 7 days', 2, 7], ['8 to 30 days', 8, 30], ['1 to 3 months', 31, 90], ['3 to 12 months', 91, 365], ['Over a year', 366, Infinity],
];
export function timeToOnset(rows) {
  const day = 86400000;
  const days = [];
  let invalid = 0;
  for (const r of rows) {
    if (!r.drug_start_date || !r.event_date) continue;
    const d = Math.round((new Date(r.event_date) - new Date(r.drug_start_date)) / day);
    if (d < 0) { invalid++; continue; }
    days.push(d);
  }
  days.sort((a, b) => a - b);
  const mid = days.length / 2;
  const median = days.length ? (days.length % 2 ? days[Math.floor(mid)] : Math.round((days[mid - 1] + days[mid]) / 2)) : null;
  return {
    withDates: days.length, notRecorded: rows.length - days.length - invalid, invalid, medianDays: median,
    quartiles: days.length >= 4 ? [days[Math.floor(days.length * 0.25)], days[Math.floor(days.length * 0.75)]] : null,
    bands: ONSET_BANDS.map(([label, lo, hi]) => ({ label, count: days.filter((d) => d >= lo && d <= hi).length })),
  };
}

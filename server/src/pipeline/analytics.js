import { hashObject, fmtInt } from '../lib/util.js';
import { COUNTRY_NAMES } from '../data/terminology.js';

/**
 * Deterministic analytics. Every figure shown to a user is produced here,
 * with its method, method version and a fingerprint of its inputs, so that
 * re-running on identical data gives identical results.
 */
export const METHOD_VERSION = '2.0.0';
export const SMALL_CELL = 5; // breakdown cells below this are shown as "fewer than 5"
export const MIN_CASES_FOR_RATIO = 3;

const Z = 1.959963984540054;
const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/** 2×2 table measures used to screen spontaneous reports. */
export function disproportionality(a, drugTotal, eventTotal, allTotal) {
  const b = drugTotal - a;
  const c = eventTotal - a;
  const d = allTotal - a - b - c;
  const out = { a, b, c, d, valid: false, reason: null };
  if ([a, b, c, d].some((x) => !Number.isFinite(x) || x < 0)) { out.reason = 'Counts are inconsistent, so ratios cannot be calculated.'; return out; }
  if (a < MIN_CASES_FOR_RATIO) { out.reason = `Fewer than ${MIN_CASES_FOR_RATIO} reports mention both, which is too few for a reliable ratio.`; return out; }
  if (b === 0 || c === 0 || d === 0) { out.reason = 'One of the comparison groups is empty, so ratios cannot be calculated.'; return out; }
  const ror = (a / b) / (c / d);
  const seRor = Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d);
  const prr = (a / (a + b)) / (c / (c + d));
  const sePrr = Math.sqrt(1 / a - 1 / (a + b) + 1 / c - 1 / (c + d));
  const n = a + b + c + d;
  const chi2 = (n * (Math.abs(a * d - b * c) - n / 2) ** 2) / ((a + b) * (c + d) * (a + c) * (b + d));
  Object.assign(out, {
    valid: true,
    ror: round(ror), rorLow: round(Math.exp(Math.log(ror) - Z * seRor)), rorHigh: round(Math.exp(Math.log(ror) + Z * seRor)),
    prr: round(prr), prrLow: round(Math.exp(Math.log(prr) - Z * sePrr)), prrHigh: round(Math.exp(Math.log(prr) + Z * sePrr)),
    chi2: round(chi2, 1),
  });
  // Screening criteria (both are common in published practice; neither establishes causation).
  out.rorScreen = out.rorLow > 1 && a >= MIN_CASES_FOR_RATIO;
  out.evansScreen = out.prr >= 2 && out.chi2 >= 4 && a >= MIN_CASES_FOR_RATIO;
  return out;
}

/** Aggregate openFDA daily counts into calendar years. */
export function byYear(dailyCounts) {
  const m = new Map();
  for (const r of dailyCounts || []) {
    const y = String(r.time).slice(0, 4);
    m.set(y, (m.get(y) || 0) + r.count);
  }
  return m;
}

export function yearlyTrend(pairDaily, drugDaily, window) {
  const pair = byYear(pairDaily);
  const drug = byYear(drugDaily);
  const fromY = Number(window.from.slice(0, 4));
  const toY = Number(window.to.slice(0, 4));
  const thisYear = new Date().getFullYear();
  const rows = [];
  for (let y = fromY; y <= toY; y++) {
    const p = pair.get(String(y)) || 0;
    const t = drug.get(String(y)) || 0;
    rows.push({ year: y, reports: p, drugReports: t, sharePct: t ? round((p / t) * 100, 2) : null, partial: y === thisYear });
  }
  // Compare the last two complete years with the two before them.
  const complete = rows.filter((r) => !r.partial);
  let change = null;
  if (complete.length >= 4) {
    const last = complete.slice(-2); const prev = complete.slice(-4, -2);
    const sum = (a, k) => a.reduce((s, r) => s + r[k], 0);
    const lr = sum(last, 'reports'); const pr = sum(prev, 'reports');
    const ls = sum(last, 'drugReports') ? lr / sum(last, 'drugReports') : null;
    const ps = sum(prev, 'drugReports') ? pr / sum(prev, 'drugReports') : null;
    change = {
      periodRecent: `${last[0].year}–${last[1].year}`, periodBefore: `${prev[0].year}–${prev[1].year}`,
      recentReports: lr, beforeReports: pr,
      reportsChangePct: pr >= SMALL_CELL ? round(((lr - pr) / pr) * 100, 0) : null,
      shareChangePct: ps && ps > 0 && pr >= SMALL_CELL ? round(((ls - ps) / ps) * 100, 0) : null,
    };
  }
  return { rows, change };
}

/** Turn openFDA term counts into a table with small-cell protection. */
export function breakdown(counts, labelFn = (t) => t, totalN = null) {
  const total = totalN ?? counts.reduce((s, r) => s + r.count, 0);
  return counts.map((r) => ({
    key: String(r.term),
    label: labelFn(String(r.term)),
    count: r.count,
    display: r.count < SMALL_CELL ? `fewer than ${SMALL_CELL}` : fmtInt(r.count),
    pct: total && r.count >= SMALL_CELL ? round((r.count / total) * 100, 1) : null,
  }));
}

export function countFrom(counts, key) {
  return (counts || []).find((r) => String(r.term) === String(key))?.count || 0;
}

/** Data-quality profile from the sample of individual reports. */
export function sampleProfile(cases) {
  const n = cases.length;
  if (!n) return { n: 0 };
  const pct = (k) => round((k / n) * 100, 0);
  const ages = cases.map((c) => c.age).filter((a) => a != null && a >= 0 && a < 120);
  const bands = [['Under 2', 0, 2], ['2–11', 2, 12], ['12–17', 12, 18], ['18–44', 18, 45], ['45–64', 45, 65], ['65–74', 65, 75], ['75 and over', 75, 200]];
  const ageBands = bands.map(([label, lo, hi]) => {
    const k = ages.filter((a) => a >= lo && a < hi).length;
    return { label, count: k, display: k < SMALL_CELL ? (k === 0 ? '0' : `fewer than ${SMALL_CELL}`) : String(k) };
  });
  const median = ages.length ? [...ages].sort((x, y) => x - y)[Math.floor(ages.length / 2)] : null;
  // Possible duplicates: the same published case sent in by several companies, or
  // matching patient details (age, sex, country, reactions, year) from different senders.
  const groups = new Map();
  const addTo = (key, c) => { if (!groups.has(key)) groups.set(key, []); groups.get(key).push(c); };
  for (const c of cases) {
    if (c.literatureRef) addTo(`lit:${c.literatureRef.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60)}`, c);
    if (c.age != null && c.sex && c.sex !== 'Unknown') addTo(`pt:${c.age}|${c.sex}|${c.country}|${[...c.matchedReactions].sort().join(',')}|${String(c.received).slice(0, 4)}`, c);
  }
  const dupIds = new Set();
  for (const g of groups.values()) if (g.length > 1) g.slice(1).forEach((c) => dupIds.add(c.id));
  const possibleDup = dupIds.size;
  const literaturePct = pct(cases.filter((c) => c.literatureRef).length);
  const withdrawn = cases.filter((c) => c.action === 'Medicine stopped');
  return {
    n,
    missingAgePct: pct(n - ages.length),
    missingSexPct: pct(cases.filter((c) => !c.sex || c.sex === 'Unknown').length),
    missingCountryPct: pct(cases.filter((c) => !c.country).length),
    consumerPct: pct(cases.filter((c) => c.reporter?.startsWith('Consumer')).length),
    healthProfessionalPct: pct(cases.filter((c) => c.reporter && !c.reporter.startsWith('Consumer') && c.reporter !== 'Lawyer').length),
    suspectedPct: pct(cases.filter((c) => c.role === 'Suspected' || c.role === 'Interacting').length),
    manyMedicinesPct: pct(cases.filter((c) => c.otherMedicines >= 5).length),
    possibleDuplicates: possibleDup,
    duplicateIds: [...dupIds],
    literaturePct,
    seriousPct: pct(cases.filter((c) => c.serious).length),
    medianAge: median,
    ageBands,
    dechallenge: {
      stopped: withdrawn.length,
      // Positive dechallenge is not structured in this source; we only report what is coded.
      rechallengePositive: cases.filter((c) => c.rechallenge === 'Reaction came back').length,
      rechallengeNegative: cases.filter((c) => c.rechallenge === 'Reaction did not come back').length,
    },
  };
}

/** Did reporting jump after a public regulatory action? (stimulated reporting) */
export function notorietyCheck(trendRows, actions) {
  const out = [];
  for (const a of actions) {
    if (!a.date) continue;
    const y = Number(String(a.date).slice(0, 4));
    const before = trendRows.filter((r) => r.year >= y - 3 && r.year < y && !r.partial);
    const after = trendRows.filter((r) => r.year > y && r.year <= y + 3 && !r.partial);
    if (before.length < 2 || after.length < 2) continue;
    const avg = (rows) => rows.reduce((s, r) => s + r.reports, 0) / rows.length;
    const b = avg(before); const af = avg(after);
    if (b >= SMALL_CELL && af >= 2 * b) out.push({ actionTitle: a.title, year: y, before: round(b, 0), after: round(af, 0) });
  }
  return out;
}

const countryName = (c) => COUNTRY_NAMES[c] || c;

/**
 * Build all metrics. Returns { metrics, tables, quality, screening }.
 * cohort = output of gatherCases().
 */
export function analyse(plan, cohort, regulatoryActions = []) {
  const metrics = [];
  let n = 0;
  const add = (m) => {
    n += 1;
    const metric = { id: `M${n}`, methodVersion: METHOD_VERSION, ...m };
    metric.inputsHash = hashObject(m.inputs || {}).slice(0, 16);
    metrics.push(metric);
    return metric;
  };
  const fda = cohort.fda;
  const tables = {};
  const quality = { flags: [] };
  const screening = {};

  if (fda?.available) {
    const pairLabel = fda.hasEvents ? 'Reports mentioning both the medicine and the reaction' : 'Reports mentioning the medicine';
    add({ key: 'pair_reports', label: pairLabel, value: fda.pairTotal, display: fmtInt(fda.pairTotal), method: 'Count of reports',
      explanation: 'Number of reports in the FDA adverse event reporting system that list the medicine (as suspected or other medicine) and at least one of the selected reaction terms, within the chosen period and filters.',
      inputs: { search: fda.searches.pair, retrieved: fda.fetchedAt } });
    add({ key: 'drug_reports', label: 'All reports mentioning the medicine', value: fda.drugTotal, display: fmtInt(fda.drugTotal), method: 'Count of reports',
      explanation: 'All reports listing the medicine in the same period and filters, whatever the reaction.', inputs: { search: fda.searches.drug } });
    if (fda.hasEvents) {
      const share = fda.drugTotal ? (fda.pairTotal / fda.drugTotal) * 100 : null;
      add({ key: 'share', label: 'Share of the medicine’s reports that mention the reaction', value: round(share, 2),
        display: share == null ? '—' : `${round(share, 2)}%`, method: 'Proportion',
        explanation: 'Reports mentioning both, divided by all reports for the medicine. This is a share of reports, not how often the reaction happens in patients — the number of people taking the medicine is not known.',
        inputs: { pair: fda.pairTotal, drug: fda.drugTotal } });
      const dp = disproportionality(fda.pairTotal, fda.drugTotal, fda.eventTotal, fda.allTotal);
      screening.primary = dp;
      if (dp.valid) {
        add({ key: 'ror', label: 'Reporting odds ratio', value: dp.ror, display: `${dp.ror} (95% range ${dp.rorLow}–${dp.rorHigh})`, method: 'Reporting odds ratio with 95% confidence interval',
          explanation: 'Compares how often this reaction is reported with this medicine versus with all other medicines in the database. A value above 1 whose whole range is above 1 means the reaction is reported more often than expected for this medicine. It flags a pattern worth reviewing; it does not show that the medicine causes the reaction.',
          inputs: { a: dp.a, b: dp.b, c: dp.c, d: dp.d } });
        add({ key: 'prr', label: 'Proportional reporting ratio', value: dp.prr, display: `${dp.prr} (95% range ${dp.prrLow}–${dp.prrHigh}); chi-squared ${dp.chi2}`, method: 'Proportional reporting ratio with 95% confidence interval and Yates chi-squared',
          explanation: 'The share of this medicine’s reports that mention the reaction, divided by the same share for all other medicines. A common screening rule treats a ratio of at least 2, with chi-squared of at least 4 and at least 3 reports, as worth reviewing.',
          inputs: { a: dp.a, b: dp.b, c: dp.c, d: dp.d } });
      } else {
        add({ key: 'ror', label: 'Reporting odds ratio', value: null, display: 'Not calculated', suppressed: true, method: 'Reporting odds ratio', explanation: dp.reason, inputs: { a: dp.a } });
      }

      // Comparators share the same reference counts.
      tables.comparators = (fda.comparators || []).map((cmp) => {
        const d2 = disproportionality(cmp.pairTotal, cmp.drugTotal, fda.eventTotal, fda.allTotal);
        const m = add({ key: `cmp_${cmp.name}`, label: `Reporting odds ratio — ${cmp.name}`, value: d2.valid ? d2.ror : null,
          display: d2.valid ? `${d2.ror} (95% range ${d2.rorLow}–${d2.rorHigh})` : 'Not calculated', suppressed: !d2.valid,
          method: 'Reporting odds ratio with 95% confidence interval', explanation: d2.valid ? 'Same calculation for the comparison medicine, using the same reactions, period and filters.' : d2.reason,
          inputs: { a: d2.a, b: d2.b, c: d2.c, d: d2.d } });
        return { name: cmp.name, pairReports: cmp.pairTotal, drugReports: cmp.drugTotal, sharePct: cmp.drugTotal ? round((cmp.pairTotal / cmp.drugTotal) * 100, 2) : null, ...d2, metricId: m.id };
      });
    }

    // Seriousness
    const sTotal = fda.pairTotal;
    const serious = countFrom(fda.counts.serious, 1);
    const deaths = countFrom(fda.counts.death, 1);
    const hosp = countFrom(fda.counts.hospitalisation, 1);
    const life = countFrom(fda.counts.lifeThreatening, 1);
    const disab = countFrom(fda.counts.disabling, 1);
    const sp = (k) => (sTotal && k >= SMALL_CELL ? ` (${round((k / sTotal) * 100, 1)}%)` : '');
    add({ key: 'serious', label: 'Reports classed as serious', value: serious, display: serious < SMALL_CELL && serious > 0 ? 'fewer than 5' : `${fmtInt(serious)}${sp(serious)}`, method: 'Count of reports',
      explanation: 'Reports where the reporter marked the case as serious (death, life-threatening, hospitalisation, disability, birth defect or other medically important condition).', inputs: { pair: sTotal } });
    add({ key: 'deaths', label: 'Reports with a fatal outcome', value: deaths, display: deaths < SMALL_CELL && deaths > 0 ? 'fewer than 5' : `${fmtInt(deaths)}${sp(deaths)}`, method: 'Count of reports',
      explanation: 'Reports where death was recorded. A death in a report does not mean the medicine or the reaction caused it; patients are often very unwell or taking several medicines.', inputs: { pair: sTotal } });
    tables.seriousness = [
      { label: 'Death', count: deaths }, { label: 'Life-threatening', count: life }, { label: 'Hospitalisation', count: hosp },
      { label: 'Disability', count: disab },
    ].map((r) => ({ ...r, display: r.count > 0 && r.count < SMALL_CELL ? 'fewer than 5' : fmtInt(r.count) }));

    const trend = yearlyTrend(fda.trendPair, fda.trendDrug, plan.window);
    tables.trend = trend.rows;
    if (trend.change) {
      const c = trend.change;
      add({ key: 'trend', label: `Change in reports, ${c.periodRecent} vs ${c.periodBefore}`, value: c.reportsChangePct,
        display: c.reportsChangePct == null ? 'Too few reports to compare' : `${c.reportsChangePct > 0 ? '+' : ''}${c.reportsChangePct}% (${fmtInt(c.recentReports)} vs ${fmtInt(c.beforeReports)})${c.shareChangePct != null ? `; share of the medicine’s reports ${c.shareChangePct > 0 ? '+' : ''}${c.shareChangePct}%` : ''}`,
        suppressed: c.reportsChangePct == null, method: 'Comparison of two-year periods',
        explanation: 'Compares the last two complete years with the two years before. The change in share adjusts for overall changes in how much the medicine is reported.', inputs: c });
    }
    tables.sex = breakdown(fda.counts.sex, (t) => ({ 0: 'Unknown', 1: 'Male', 2: 'Female' }[t] || 'Unknown'));
    tables.countries = breakdown(fda.counts.countries.slice(0, 12), countryName);
    tables.reporters = breakdown(fda.counts.reporters, (t) => ({ 1: 'Physician', 2: 'Pharmacist', 3: 'Other health professional', 4: 'Lawyer', 5: 'Consumer' }[t] || 'Not stated'));
    tables.coReported = breakdown(fda.counts.coReported.slice(0, 15), (t) => t.charAt(0) + t.slice(1).toLowerCase(), sTotal);
    tables.topReactionsForDrug = breakdown(fda.counts.drugTopReactions.slice(0, 15), (t) => t.charAt(0) + t.slice(1).toLowerCase(), fda.drugTotal);

    const india = countFrom(fda.counts.countries, 'IN');
    if (plan.geography === 'all') {
      add({ key: 'india', label: 'Of these, reports from India', value: india, display: india > 0 && india < SMALL_CELL ? 'fewer than 5' : fmtInt(india), method: 'Count of reports',
        explanation: 'Reports whose country of occurrence is India. India’s own programme (PvPI) holds many more Indian reports that are not part of this database.', inputs: { pair: sTotal } });
    }

    const prof = sampleProfile(fda.sample);
    tables.ageBands = prof.ageBands || [];
    tables.sampleProfile = prof;
    if (prof.n) {
      add({ key: 'median_age', label: 'Median age in the most recent reports', value: prof.medianAge, display: prof.medianAge == null ? 'Not recorded' : `${prof.medianAge} years (age missing in ${prof.missingAgePct}%)`,
        method: 'Median of recent individual reports', explanation: `Based on the ${prof.n} most recent individual reports.`, inputs: { n: prof.n } });
      if (prof.missingAgePct >= 30) quality.flags.push({ level: 'caution', text: `Age is missing in ${prof.missingAgePct}% of recent reports, so age patterns are uncertain.` });
      if (prof.missingSexPct >= 30) quality.flags.push({ level: 'caution', text: `Sex is missing in ${prof.missingSexPct}% of recent reports.` });
      if (prof.consumerPct >= 40) quality.flags.push({ level: 'info', text: `${prof.consumerPct}% of recent reports came from consumers rather than health professionals; these are often less medically detailed.` });
      if (prof.manyMedicinesPct >= 30) quality.flags.push({ level: 'caution', text: `In ${prof.manyMedicinesPct}% of recent reports the patient was taking five or more other medicines, which makes it harder to attribute the reaction.` });
      if (prof.suspectedPct < 60) quality.flags.push({ level: 'caution', text: `Only ${prof.suspectedPct}% of recent reports name this medicine as the suspected cause; in the rest it is listed as another medicine the patient was taking.` });
      if (prof.possibleDuplicates > 0) quality.flags.push({ level: 'caution', text: `${prof.possibleDuplicates} of the ${prof.n} most recent reports may describe the same patient as another report (same published case, or matching age, sex, country and reaction).` });
      if (prof.literaturePct >= 20) quality.flags.push({ level: 'info', text: `${prof.literaturePct}% of recent reports come from published articles; the same published case is often reported by several companies.` });
      if (plan.geography && plan.geography !== 'all' && plan.geography !== 'US' && prof.seriousPct >= 90) quality.flags.push({ level: 'info', text: 'Almost all reports from outside the United States are serious, because companies only have to send serious foreign cases to the FDA. Seriousness shares are therefore not comparable with US data.' });
    }
    quality.flags.push({ level: 'info', text: 'Counts include reports where the medicine was suspected and where it was only another medicine being taken. Reports are unverified and one patient can appear in more than one report.' });
    for (const nt of notorietyCheck(trend.rows, regulatoryActions)) {
      quality.flags.push({ level: 'caution', text: `Reports rose from about ${nt.before} to ${nt.after} a year after "${nt.actionTitle}" (${nt.year}). Publicity can increase reporting without any change in real risk.` });
    }
  } else if (cohort.fda) {
    quality.flags.push({ level: 'gap', text: 'FDA adverse event reports could not be reached, so case counts and patterns are missing from this run.' });
  }

  // Organisation's own cases
  if (cohort.org?.total) {
    const o = cohort.org;
    add({ key: 'org_cases', label: 'Matching cases in your organisation’s data', value: o.total, display: fmtInt(o.total), method: 'Count of uploaded case records',
      explanation: `Case records uploaded to this organisation that match the medicine${plan.events.length ? ' and reaction' : ''} (duplicates excluded).`, inputs: { datasets: o.datasets } });
    add({ key: 'org_serious', label: 'Of your organisation’s cases, serious', value: o.serious, display: o.serious < SMALL_CELL && o.serious > 0 ? 'fewer than 5' : fmtInt(o.serious), method: 'Count of uploaded case records',
      explanation: 'Uploaded cases marked serious.', inputs: { total: o.total } });
    tables.orgCases = o;
  }

  // Expectedness from the product label
  if (cohort.label) {
    tables.label = cohort.label;
  }
  return { metrics, tables, quality, screening, methodVersion: METHOD_VERSION };
}

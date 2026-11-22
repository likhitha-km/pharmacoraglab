import { test } from 'node:test';
import assert from 'node:assert/strict';
import { disproportionality, yearlyTrend, breakdown, sampleProfile, notorietyCheck } from '../src/pipeline/analytics.js';
import { ruleCheck, softenWording, numbersIn, ensureBalance } from '../src/pipeline/verification.js';
import { keySentence, weighFallback, ruleStrength } from '../src/pipeline/synthesis.js';
import { invAccess, SYSTEM_ROLES } from '../src/permissions/index.js';
import { maskPersonalInfo, chunkText, encrypt, decrypt, pseudonym, hashObject } from '../src/lib/util.js';
import { parseDate, parseSex, parseSerious, suggestMapping } from '../src/routes/data.js';
import { highlights } from '../src/pipeline/evidence.js';
import { parseArticles } from '../src/sources/pubmed.js';

// ─── Statistics (checked against hand calculation) ─────────────────────────
test('reporting odds ratio and PRR match hand calculation', () => {
  // a=20, drug total=100 (b=80), event total=200 (c=180), all=10000 (d=9720)
  const r = disproportionality(20, 100, 200, 10000);
  assert.equal(r.valid, true);
  assert.equal(r.d, 9720);
  assert.equal(r.ror, 13.5); // (20/80)/(180/9720)
  assert.equal(r.prr, 11); // (20/100)/(180/9900)
  assert.ok(r.rorLow > 8 && r.rorHigh < 23);
  assert.equal(r.rorScreen, true);
  assert.equal(r.evansScreen, true);
});

test('ratios are withheld when there are too few reports', () => {
  const r = disproportionality(2, 100, 200, 10000);
  assert.equal(r.valid, false);
  assert.match(r.reason, /Fewer than 3/);
});

test('inconsistent counts are rejected', () => {
  assert.equal(disproportionality(50, 40, 200, 10000).valid, false);
});

test('identical inputs give identical outputs (reproducibility)', () => {
  assert.deepEqual(disproportionality(37, 1234, 5678, 9_000_000), disproportionality(37, 1234, 5678, 9_000_000));
  assert.equal(hashObject({ b: 1, a: [2, 3] }), hashObject({ a: [2, 3], b: 1 }));
});

test('yearly trend compares the last two complete years and adjusts for volume', () => {
  const pair = [{ time: '20200105', count: 10 }, { time: '20210105', count: 10 }, { time: '20220105', count: 20 }, { time: '20230105', count: 20 }];
  const drug = [{ time: '20200105', count: 100 }, { time: '20210105', count: 100 }, { time: '20220105', count: 100 }, { time: '20230105', count: 100 }];
  const t = yearlyTrend(pair, drug, { from: '2020-01-01', to: '2023-12-31' });
  assert.equal(t.rows.length, 4);
  assert.equal(t.change.reportsChangePct, 100);
  assert.equal(t.change.shareChangePct, 100);
});

test('small cells are not shown as exact numbers', () => {
  const b = breakdown([{ term: 'A', count: 3 }, { term: 'B', count: 50 }]);
  assert.equal(b[0].display, 'fewer than 5');
  assert.equal(b[0].pct, null);
  assert.equal(b[1].display, '50');
});

test('possible duplicates are detected from shared published case or matching details', () => {
  const base = { sex: 'Female', country: 'IN', matchedReactions: ['STEVENS-JOHNSON SYNDROME'], received: '2024-01-01', reporter: 'Physician', role: 'Suspected', otherMedicines: 0 };
  const p = sampleProfile([
    { ...base, id: '1', age: 30, literatureRef: 'Rao A. Case of SJS. J Indian Derm 2024' },
    { ...base, id: '2', age: 31, literatureRef: 'Rao A. Case of SJS. J Indian Derm 2024' },
    { ...base, id: '3', age: 50 }, { ...base, id: '4', age: 50 }, { ...base, id: '5', age: 70 },
  ]);
  assert.equal(p.possibleDuplicates, 2);
  assert.equal(p.literaturePct, 40);
});

test('publicity effect is flagged when reports double after a regulatory action', () => {
  const rows = [2016, 2017, 2018, 2020, 2021, 2022].map((year, i) => ({ year, reports: i < 3 ? 10 : 30, partial: false }));
  assert.equal(notorietyCheck(rows, [{ title: 'Label change', date: '2019-03' }]).length, 1);
});

// ─── Statement checking ─────────────────────────────────────────────────────
const sources = new Map([
  ['E1', { text: 'A cohort of 1,204 patients found no increased risk of hepatotoxicity.' }],
  ['M1', { text: 'Reports mentioning both: 933. 933' }],
]);
test('a statement whose figure is not in its source is rejected', () => {
  const r = ruleCheck({ text: 'There were 1,500 reports.', refs: ['M1'] }, 'summary', sources);
  assert.equal(r.status, 'unsupported');
});
test('a statement whose figures appear in the cited source passes the fixed rules', () => {
  assert.equal(ruleCheck({ text: '933 reports mention both.', refs: ['M1'] }, 'summary', sources).status, 'pass');
  assert.equal(ruleCheck({ text: 'A cohort of 1,204 patients found no increased risk.', refs: ['E1'] }, 'literature', sources).status, 'pass');
});
test('invented source references are removed and the statement fails', () => {
  const r = ruleCheck({ text: 'Something important.', refs: ['E99'] }, 'summary', sources);
  assert.equal(r.status, 'unsupported');
  assert.deepEqual(r.refs, []);
});
test('guidance sections may have no source', () => {
  assert.equal(ruleCheck({ text: 'Review the fatal cases.', refs: [] }, 'next_steps', sources).status, 'guidance');
});
test('causal overstatement is softened', () => {
  const r = softenWording('Carbamazepine causes SJS and this proves the risk; the drug is safe otherwise.');
  assert.equal(r.changed, true);
  assert.doesNotMatch(r.text, /\bcauses\b|\bproves\b|is safe/);
});
test('numbers are extracted without years being confused for counts', () => {
  assert.deepEqual(numbersIn('In 2021, 1,204 patients (12.5%)'), ['2021', '1204', '12.5']);
});
test('contradicting evidence is always added to the brief and gaps disclosed', () => {
  const brief = { sections: ['summary', 'contradictions', 'limitations'].map((key) => ({ key, title: key, claims: [] })), removed: [] };
  const ev = [{ ref: 'E2', included: true, stance: 'contradicting', studyType: 'Cohort', publishedAt: '2020', keyFinding: 'No association was found.' }];
  ensureBalance(brief, ev, [{ source: 'PubMed', status: 'unavailable' }]);
  assert.equal(brief.sections[1].claims[0].refs[0], 'E2');
  assert.ok(brief.sections[2].claims.some((c) => /PubMed could not be searched/.test(c.text)));
});

test('the most informative sentence is chosen, not the background', () => {
  const t = 'Background: Skin reactions are serious. Methods: We reviewed records. Results: Carbamazepine was the most common culprit drug for Stevens-Johnson syndrome (48%).';
  assert.match(keySentence(t, { drugNames: ['carbamazepine'], phrases: ['stevens-johnson syndrome'] }), /^Results/);
});
test('rule-based weighing only calls a study contradicting when the negative finding is about the medicine or reaction', () => {
  const terms = { drugNames: ['metformin'], phrases: ['lactic acidosis'] };
  const [a, b] = weighFallback([
    { ref: 'E1', sourceKind: 'literature', title: 'Cohort', passage: 'Metformin use was not associated with lactic acidosis in patients with moderate kidney disease.' },
    { ref: 'E2', sourceKind: 'literature', title: 'Other', passage: 'Metformin was associated with lactic acidosis in two cases. Age showed no significant difference between groups.' },
  ], terms);
  assert.equal(a.stance, 'contradicting');
  assert.notEqual(b.stance, 'contradicting');
});
test('evidence strength rules', () => {
  const s = ruleStrength({ screening: { primary: { valid: true, rorScreen: true, evansScreen: true } } },
    [{ included: true, stance: 'supporting', qualityTier: 'official' }, { included: true, stance: 'supporting', qualityTier: 'higher' }, { included: true, stance: 'supporting', qualityTier: 'moderate' }], { fda: { pairTotal: 100 } });
  assert.equal(s.strength, 'strong');
  assert.equal(ruleStrength({ screening: {} }, [], { fda: { pairTotal: 0 } }).strength, 'insufficient');
});

// ─── Permissions ────────────────────────────────────────────────────────────
const role = (k) => new Set(SYSTEM_ROLES.find((r) => r.key === k).permissions);
const ctx = (key, id = 'u1', org = 'o1') => ({ user: { id }, orgId: org, membership: { org_id: org }, permissions: role(key), teamIds: new Set() });
const inv = { id: 'i1', org_id: 'o1', owner_id: 'u1', visibility: 'members', status: 'pending_review', team_id: null };

test('owners cannot approve their own investigation', () => {
  const a = invAccess(ctx('pv_lead', 'u1'), inv, 'owner');
  assert.equal(a.canReview, true);
  assert.equal(a.canApprove, false);
  assert.equal(invAccess(ctx('pv_lead', 'u2'), inv, null).canApprove, true);
});
test('an assigned medical reviewer can approve; an unassigned one cannot see it', () => {
  assert.equal(invAccess(ctx('medical_reviewer', 'u3'), inv, 'reviewer').canApprove, true);
  assert.equal(invAccess(ctx('medical_reviewer', 'u4'), inv, null).canView, false);
});
test('auditors can see everything but change nothing', () => {
  const a = invAccess(ctx('auditor', 'u5'), inv, null);
  assert.equal(a.canView, true);
  assert.equal(a.canEdit || a.canReview || a.canApprove || a.canExport, false);
});
test('no access at all across organisations, whatever the role', () => {
  const a = invAccess(ctx('org_admin', 'u9', 'o2'), inv, 'owner');
  assert.equal(a.canView, false);
});
test('organisation admins cannot sign off findings by default', () => {
  assert.equal(role('org_admin').has('report.approve'), false);
});

// ─── Privacy & data handling ────────────────────────────────────────────────
test('personal details are hidden', () => {
  const m = maskPersonalInfo('Patient name: Ramesh Kumar, Mr. Suresh Patel, call +91 98765 43210, ramesh@mail.com, Aadhaar 1234 5678 9012, MRN: AB12345, DOB 01/02/1980');
  for (const leaked of ['Ramesh', 'Suresh', '98765', 'ramesh@mail.com', '9012', 'AB12345', '01/02/1980']) assert.ok(!m.text.includes(leaked), leaked);
  assert.ok(m.found.includes('email'));
});
test('encryption round-trips and pseudonyms are stable per organisation', () => {
  assert.equal(decrypt(encrypt('secret narrative')), 'secret narrative');
  assert.equal(pseudonym('CASE-1', 'o1'), pseudonym(' case-1 ', 'o1'));
  assert.notEqual(pseudonym('CASE-1', 'o1'), pseudonym('CASE-1', 'o2'));
});
test('upload parsing: dates (day first), sex, seriousness and column matching', () => {
  assert.equal(parseDate('05/03/2024'), '2024-03-05');
  assert.equal(parseDate('2024-3-5'), '2024-03-05');
  assert.equal(parseDate('31/02/2024'), null);
  assert.equal(parseSex('F'), 'Female');
  assert.equal(parseSerious('Non-serious'), false);
  const m = suggestMapping(['Case No', 'Suspect Drug', 'Adverse Event', 'Onset Date', 'Patient Age', 'Gender', 'Serious?']);
  assert.equal(m.drug, 'Suspect Drug');
  assert.equal(m.reaction, 'Adverse Event');
  assert.equal(m.caseId, 'Case No');
});
test('passages keep exact character offsets', () => {
  const text = 'One. '.repeat(400);
  for (const c of chunkText(text, { size: 300, overlap: 50 })) assert.equal(text.replace(/\s+/g, ' ').trim().slice(c.start, c.end).trim(), c.text);
});
test('highlights point at the right words', () => {
  const t = 'Carbamazepine-induced Stevens-Johnson syndrome';
  const [r1] = highlights(t, ['carbamazepine']);
  assert.equal(t.slice(r1[0], r1[1]).toLowerCase(), 'carbamazepine');
});
test('PubMed records are read correctly, including retraction status', () => {
  const xml = `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">123</PMID><Article><Journal><Title>Test Journal</Title><JournalIssue><PubDate><Year>2022</Year></PubDate></JournalIssue></Journal><ArticleTitle>Drug &amp; risk</ArticleTitle><Abstract><AbstractText Label="RESULTS">No increase was seen.</AbstractText></Abstract><PublicationTypeList><PublicationType UI="D1">Retracted Publication</PublicationType></PublicationTypeList></Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="doi">10.1/x</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>`;
  const [a] = parseArticles(xml);
  assert.equal(a.pmid, '123'); assert.equal(a.title, 'Drug & risk'); assert.equal(a.pubYear, '2022'); assert.equal(a.doi, '10.1/x');
  assert.match(a.abstractText, /^Results: No increase/);
  assert.deepEqual(a.pubTypeList.pubType, ['Retracted Publication']);
});

// ─── Time to onset and upload mapping ───────────────────────────────────────
import { timeToOnset } from '../src/pipeline/cases.js';
test('time to onset uses only real start and reaction dates', () => {
  const r = timeToOnset([
    { drug_start_date: '2024-01-01', event_date: '2024-01-05' }, { drug_start_date: '2024-01-01', event_date: '2024-03-01' },
    { drug_start_date: '2024-02-01', event_date: '2024-01-01' }, { event_date: '2024-01-01' }, { drug_start_date: '2024-01-01', event_date: '2024-01-01' },
  ]);
  assert.equal(r.withDates, 3); assert.equal(r.invalid, 1); assert.equal(r.notRecorded, 1); assert.equal(r.medianDays, 4);
  assert.deepEqual(r.bands.map((b) => b.count), [1, 1, 0, 1, 0, 0]);
});
test('upload mapping tells the medicine start date from the reaction date', () => {
  const m = suggestMapping(['Case ID', 'Drug name', 'Reaction', 'Drug start date', 'Onset date']);
  assert.equal(m.drugStartDate, 'Drug start date'); assert.equal(m.eventDate, 'Onset date');
});

// ─── Agents ─────────────────────────────────────────────────────────────────
import { bestParagraph } from '../src/agents/fullTextReader.js';
import { cleanTerms } from '../src/agents/counterEvidence.js';
import { checkAnswer, tableText } from '../src/agents/followUp.js';
test('the full-text reader picks a results paragraph about the medicine and the reaction', () => {
  const terms = { drugNames: ['carbamazepine'], phrases: ['stevens-johnson syndrome'] };
  const p = bestParagraph([
    { section: 'Methods', text: 'We reviewed carbamazepine records for Stevens-Johnson syndrome between 2010 and 2020 in 4 hospitals.' },
    { section: 'Results', text: 'Of 120 patients taking carbamazepine, 14 developed Stevens-Johnson syndrome within 8 weeks of starting.' },
    { section: 'Discussion', text: 'Skin reactions are serious and need attention from clinicians in every setting we studied.' },
  ], terms);
  assert.equal(p.section, 'Results');
  assert.equal(bestParagraph([{ section: 'Results', text: 'Nothing about the medicine here, only general remarks on rashes and care.' }], terms), null);
});
test('agent search words are reduced to plain words', () => {
  assert.equal(cleanTerms('HLA-B*1502 negative "patients") OR 1=1; DROP'), 'HLA-B*1502 negative patients OR 1 1 DROP');
});
test('follow-up answers keep only cited statements and flag figures not in the source', () => {
  const sources = { E1: { text: 'In 120 patients, 14 developed the reaction.' }, M4: { text: 'Reporting odds ratio: 11.56' } };
  const r = checkAnswer([
    { text: '14 of 120 patients developed the reaction.', refs: ['E1'] },
    { text: 'The reporting odds ratio was 12.9.', refs: ['M4'] },
    { text: 'This proves the medicine causes it.', refs: ['Z9'] },
  ], sources);
  assert.equal(r.removed, 1);
  assert.equal(r.statements[0].status, 'supported');
  assert.equal(r.statements[1].status, 'partly');
});
test('case figures are available to the follow-up agent as plain lines', () => {
  const t = tableText('sex', { sex: [{ label: 'Female', count: 40, display: '40', pct: 58 }, { label: 'Male', count: 29, display: '29', pct: 42 }] });
  assert.match(t, /Female: 40 \(58%\)/);
  assert.equal(tableText('onset', { orgCases: { onset: { withDates: 0 } } }), null);
});

import * as epmc from '../sources/europepmc.js';
import * as pubmed from '../sources/pubmed.js';
import * as fda from '../sources/openfda.js';
import { SourceUnavailable } from '../lib/fetcher.js';
import { upsertDocument, searchPassages, getDocuments } from '../services/library.js';
import { INDIA_REGULATORY } from '../data/india_regulatory.js';
import { uniq, titleCase, sha256 } from '../lib/util.js';
import { allEventTerms } from './cases.js';

const QUALITY_TEXT = {
  higher: 'Larger or more controlled study design (trial, systematic review or meta-analysis).',
  moderate: 'Observational or reported-case analysis: can show an association, cannot show cause.',
  lower: 'Single cases, small series or laboratory work: useful early warnings, weak for judging risk.',
  official: 'Official regulatory or product information.',
  organisation: 'Document provided by your organisation.',
};

const termToPhrase = (t) => t.toLowerCase();

export function searchTerms(plan) {
  const drug = plan.drugs[0];
  const drugNames = uniq([...(drug?.ingredients || []), drug?.name, drug && !['As written'].includes(drug.matchedBy) ? drug.mention : null]
    .filter(Boolean).map((s) => s.toLowerCase()).filter((s) => !s.includes('+')));
  if (drugNames.includes('acetaminophen')) drugNames.push('paracetamol');
  if (drugNames.includes('rifampin')) drugNames.push('rifampicin');
  if (drugNames.includes('valproic acid')) drugNames.push('valproate');
  const phrases = uniq([...plan.events.map((e) => e.phrase.toLowerCase()), ...allEventTerms(plan).slice(0, 8).map(termToPhrase)]);
  return { drugNames: uniq(drugNames), phrases };
}

/** Character ranges to highlight: medicine names and reaction phrases. */
export function highlights(text, words) {
  const ranges = [];
  const lower = text.toLowerCase();
  for (const w of words) {
    const variants = uniq([w, w.replace(/-/g, ' '), w.replace(/ syndrome$/, ''), w.replace(/ /g, '-')]).filter((v) => v.length > 3);
    for (const v of variants) {
      let i = lower.indexOf(v);
      while (i !== -1 && ranges.length < 40) {
        ranges.push([i, i + v.length]);
        i = lower.indexOf(v, i + v.length);
      }
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push([...r]);
  }
  return merged;
}

function windowAround(text, idx, size = 700) {
  const start = Math.max(0, idx - Math.floor(size / 3));
  let s = start;
  if (s > 0) { const dot = text.lastIndexOf('. ', s + 80); if (dot > s - 200 && dot >= 0) s = dot + 2; }
  const end = Math.min(text.length, s + size);
  return { start: s, end, text: text.slice(s, end) };
}

async function collectArticles(plan, ctx, provider) {
  const { drugNames, phrases } = searchTerms(plan);
  const fromYear = Math.max(Number(plan.window.from.slice(0, 4)), 1990);
  const toYear = Number(plan.window.to.slice(0, 4));
  const seen = new Map();
  let hitTotal = 0;
  if (provider === 'pubmed') {
    const queries = pubmed.buildQueries({ drugNames, eventPhrases: phrases, fromYear, toYear, india: true });
    const lanesById = new Map();
    for (const qd of queries) {
      ctx.onProgress(`Searching PubMed: ${qd.label.toLowerCase()}`);
      const res = await pubmed.searchIds(qd.query, qd.pageSize);
      if (qd.lane === 'support') hitTotal = res.hitCount;
      for (const id of res.ids) { if (!lanesById.has(id)) lanesById.set(id, new Set()); lanesById.get(id).add(qd.lane); }
    }
    ctx.onProgress(`Reading ${lanesById.size} abstracts`);
    const records = await pubmed.fetchArticles([...lanesById.keys()]);
    for (const r of records) seen.set(r.pmid, { r, lanes: lanesById.get(r.pmid) || new Set(['support']), url: pubmed.articleUrl(r) });
    return { seen, hitTotal, sourceName: 'PubMed' };
  }
  const queries = epmc.buildQueries({ drugNames, eventPhrases: phrases, fromYear, toYear, india: true });
  for (const qd of queries) {
    ctx.onProgress(`Searching Europe PMC: ${qd.label.toLowerCase()}`);
    const res = await epmc.search(qd.query, { pageSize: qd.pageSize });
    if (qd.lane === 'support') hitTotal = res.hitCount;
    for (const r of res.results) {
      const key = r.pmid || r.doi || r.id;
      const cur = seen.get(key);
      if (cur) cur.lanes.add(qd.lane); else seen.set(key, { r, lanes: new Set([qd.lane]), url: epmc.articleUrl(r) });
    }
  }
  return { seen, hitTotal, sourceName: 'Europe PMC' };
}

async function literature(plan, ctx) {
  let got;
  try { got = await collectArticles(plan, ctx, 'pubmed'); } catch (e) {
    if (!(e instanceof SourceUnavailable)) throw e;
    ctx.onProgress('PubMed did not respond; trying Europe PMC');
    got = await collectArticles(plan, ctx, 'europepmc');
  }
  const { seen, hitTotal, sourceName } = got;
  const { items, excluded } = await screenLiterature(plan, ctx, seen, sourceName);
  return { items, excluded, hitTotal, screened: seen.size, sourceName };
}

/**
 * Screen fetched articles into evidence: must mention the medicine and the reaction, ranked by
 * meaning and keywords, rated for study design. Shared by the literature search and the agents.
 */
export async function screenLiterature(plan, ctx, seen, sourceName, { maxItems = 16, keepChallenge = 5 } = {}) {
  const { drugNames, phrases } = searchTerms(plan);
  const items = [];
  const excluded = [];
  const docIds = [];
  const docMeta = new Map();
  for (const [key, { r, lanes, url }] of seen) {
    const base = { sourceKind: 'literature', sourceName, externalId: String(key), title: r.title?.replace(/<[^>]+>/g, '') || 'Untitled article', url, publishedAt: r.firstPublicationDate || r.pubYear || null };
    if (epmc.isRetracted(r)) { excluded.push({ ...base, reason: 'Article has been retracted.' }); continue; }
    if (!r.abstractText || r.abstractText.length < 120) { excluded.push({ ...base, reason: 'No abstract available to check against.' }); continue; }
    const design = epmc.studyDesign(r);
    const content = r.abstractText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const doc = await upsertDocument({
      orgId: null, sourceKind: 'literature', sourceName, externalId: String(key), title: base.title, url: base.url, doi: r.doi,
      publishedAt: base.publishedAt, jurisdiction: 'Global', license: r.isOpenAccess === 'Y' ? 'Open access' : 'Abstract (publicly available)',
      studyType: design.design, content,
      metadata: { journal: r.journalInfo?.journal?.title || r.journalTitle || null, authors: r.authorString || null, year: r.pubYear, pmid: r.pmid || null, pubTypes: r.pubTypeList?.pubType || [], citedBy: r.citedByCount || 0 },
    });
    if (!doc) continue;
    docIds.push(doc.id);
    docMeta.set(doc.id, { r, lanes, design, contentHash: doc.contentHash });
  }
  if (!docIds.length) return { items, excluded };

  // Rank passages across the fetched articles by meaning + keywords.
  const queryText = `${plan.question} ${drugNames.join(' ')} ${phrases.join(' ')}`;
  const passages = await searchPassages(queryText, { orgId: ctx.orgId, documentIds: docIds, limit: 200 });
  const best = new Map();
  for (const p of passages) if (!best.has(p.document_id)) best.set(p.document_id, p);
  const docs = await getDocuments(docIds);
  const scored = [];
  for (const id of docIds) {
    const meta = docMeta.get(id);
    const d = docs.get(id);
    const p = best.get(id);
    const passageText = p ? p.text : d.content.slice(0, 900);
    const lower = `${d.title} ${d.content}`.toLowerCase();
    const mentionsDrug = drugNames.some((n) => lower.includes(n));
    const mentionsEvent = !phrases.length || phrases.some((e) => lower.includes(e) || lower.includes(e.replace(/-/g, ' ')));
    if (!mentionsDrug) { excluded.push({ sourceKind: 'literature', title: d.title, url: d.url, publishedAt: d.published_at, reason: 'Does not mention the medicine in the title or abstract.' }); continue; }
    if (!mentionsEvent) { excluded.push({ sourceKind: 'literature', title: d.title, url: d.url, publishedAt: d.published_at, reason: 'Does not mention the reaction in the title or abstract.' }); continue; }
    const laneBoost = (meta.lanes.has('challenge') ? 0.02 : 0) + (meta.lanes.has('design') ? 0.01 : 0) + (meta.lanes.has('india') ? 0.01 : 0);
    const tierBoost = { higher: 0.012, moderate: 0.006, lower: 0 }[meta.design.tier] || 0;
    scored.push({
      score: (p?.score || 0) + laneBoost + tierBoost,
      item: {
        sourceKind: 'literature', sourceName: meta.r.journalInfo?.journal?.title || 'Scientific literature', externalId: d.external_id,
        documentId: id, chunkId: p?.id || null, title: d.title, url: d.url, publishedAt: d.published_at, jurisdiction: 'Global',
        studyType: meta.design.design, qualityTier: meta.design.tier, qualityReason: QUALITY_TEXT[meta.design.tier],
        passage: passageText, passageStart: p?.char_start ?? 0, contentHash: meta.contentHash, relevance: p?.score || 0,
        retrievalReason: [
          meta.lanes.has('challenge') ? 'found by a search for studies reporting no or weaker association' : null,
          meta.lanes.has('design') ? 'found by a search for larger studies and reviews' : null,
          meta.lanes.has('india') ? 'study from India' : null,
          meta.lanes.has('support') ? 'mentions the medicine and the reaction' : null,
          p?.via?.length === 2 ? 'closely matches the question in meaning and wording' : p?.via?.includes('meaning') ? 'matches the question in meaning' : null,
        ].filter(Boolean).join('; '),
        lane: meta.lanes.has('challenge') ? 'challenge' : 'support',
        metadata: { journal: meta.r.journalInfo?.journal?.title || null, authors: meta.r.authorString || null, year: meta.r.pubYear, pmid: meta.r.pmid || null, pmcid: meta.r.pmcid || null, citedBy: meta.r.citedByCount || 0, abstract: d.content },
      },
    });
  }
  scored.sort((a, b) => b.score - a.score);
  // Keep challenge-lane articles even if they rank lower, so disagreement is never filtered out.
  const challenge = scored.filter((s) => s.item.lane === 'challenge').slice(0, keepChallenge);
  const rest = scored.filter((s) => !challenge.includes(s));
  const chosen = [...challenge, ...rest].slice(0, maxItems);
  for (const s of scored) if (!chosen.includes(s)) excluded.push({ sourceKind: 'literature', title: s.item.title, url: s.item.url, publishedAt: s.item.publishedAt, reason: 'Lower relevance than the articles selected (limit of 16 articles per run).' });
  for (const s of chosen) items.push(s.item);
  return { items, excluded };
}

async function productLabel(plan, ctx) {
  const drug = plan.drugs[0];
  const { results } = await fda.labels(drug, 3);
  if (!results.length) return { items: [], label: { found: false } };
  const lab = results[0];
  const sections = [];
  let content = '';
  for (const [field, name] of fda.LABEL_SECTIONS) {
    const v = Array.isArray(lab[field]) ? lab[field].join(' ') : lab[field];
    if (!v) continue;
    const text = String(v).replace(/\s+/g, ' ').trim();
    sections.push({ name, field, text, offset: content.length + name.length + 2 });
    content += `${name}: ${text}\n\n`;
  }
  if (!content) return { items: [], label: { found: false } };
  const brand = lab.openfda?.brand_name?.[0] || titleCase(drug.name);
  const effective = lab.effective_time ? `${lab.effective_time.slice(0, 4)}-${lab.effective_time.slice(4, 6)}-${lab.effective_time.slice(6, 8)}` : null;
  const url = lab.set_id ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${lab.set_id}` : null;
  const doc = await upsertDocument({
    orgId: null, sourceKind: 'label', sourceName: 'US product label (DailyMed)', externalId: lab.set_id || lab.id, title: `${brand} — US prescribing information`,
    url, publishedAt: effective, jurisdiction: 'United States', license: 'Public domain', studyType: 'Product label', content,
    metadata: { version: lab.version, manufacturer: lab.openfda?.manufacturer_name?.[0] || null, setId: lab.set_id },
  }, { sections });
  const { phrases } = searchTerms(plan);
  const items = [];
  const listedIn = [];
  for (const s of sections) {
    const lower = s.text.toLowerCase();
    const hitPhrase = phrases.find((p) => lower.includes(p) || lower.includes(p.replace(/-/g, ' ')));
    if (phrases.length && !hitPhrase) continue;
    if (!phrases.length && !['boxed_warning', 'warnings_and_cautions', 'warnings'].includes(s.field)) continue;
    if (hitPhrase) listedIn.push(s.name);
    const idx = hitPhrase ? Math.max(lower.indexOf(hitPhrase), lower.indexOf(hitPhrase.replace(/-/g, ' '))) : 0;
    const w = windowAround(s.text, Math.max(0, idx), 750);
    items.push({
      sourceKind: 'label', sourceName: 'US product label (DailyMed)', externalId: lab.set_id || lab.id, documentId: doc?.id, title: `${brand} label — ${s.name}`,
      url, publishedAt: effective, jurisdiction: 'United States', studyType: 'Product label', qualityTier: 'official', qualityReason: QUALITY_TEXT.official,
      passage: w.text, passageStart: s.offset + w.start, contentHash: doc?.contentHash, relevance: 1,
      retrievalReason: hitPhrase ? `the "${s.name}" section mentions ${hitPhrase}` : `the "${s.name}" section of the current label`, lane: 'support',
      metadata: { section: s.name, version: lab.version, effective },
    });
    if (items.length >= 4) break;
  }
  return {
    items,
    label: {
      found: true, title: `${brand} — US prescribing information`, url, effective, sectionsSearched: sections.map((s) => s.name),
      listed: phrases.length ? listedIn.length > 0 : null, listedIn,
      boxedWarning: sections.some((s) => s.field === 'boxed_warning' && phrases.some((p) => s.text.toLowerCase().includes(p))),
    },
  };
}

function regulatory(plan) {
  const ings = new Set((plan.drugs[0]?.ingredients || []).map((i) => i.toLowerCase()));
  const terms = new Set(allEventTerms(plan));
  const { phrases } = searchTerms(plan);
  const matches = INDIA_REGULATORY.filter((a) => a.drugs.some((d) => ings.has(d)))
    .map((a) => ({ a, eventMatch: a.events.some((e) => terms.has(e)) || phrases.some((p) => a.text.toLowerCase().includes(p)), popMatch: a.populations.some((p) => plan.population.includes(p)) }))
    .sort((x, y) => Number(y.eventMatch) - Number(x.eventMatch) || Number(y.popMatch) - Number(x.popMatch) || String(y.a.date).localeCompare(String(x.a.date)));
  return matches.slice(0, 6).map(({ a, eventMatch }) => ({
    sourceKind: 'regulatory', sourceName: a.authority, externalId: a.id, title: a.title, url: a.url, publishedAt: a.date,
    jurisdiction: a.id.startsWith('WHO') ? 'Global (WHO)' : 'India', studyType: a.action, qualityTier: 'official', qualityReason: QUALITY_TEXT.official,
    passage: a.text, passageStart: 0, contentHash: sha256(a.text), relevance: eventMatch ? 1 : 0.5,
    retrievalReason: eventMatch ? 'regulatory action on this medicine concerning this reaction' : 'regulatory action on this medicine (different concern)',
    lane: 'support', metadata: { action: a.action, date: a.date, regulatoryAction: true },
  }));
}

async function organisationDocs(plan, ctx) {
  const { drugNames, phrases } = searchTerms(plan);
  const passages = await searchPassages(`${plan.question} ${drugNames.join(' ')} ${phrases.join(' ')}`, { orgId: ctx.orgId, includePublic: false, limit: 20 });
  const docs = await getDocuments(uniq(passages.map((p) => p.document_id)));
  const items = [];
  const seenDoc = new Set();
  for (const p of passages) {
    const d = docs.get(p.document_id);
    if (!d || seenDoc.has(d.id)) continue;
    const lower = p.text.toLowerCase();
    if (!drugNames.some((n) => lower.includes(n) || d.title.toLowerCase().includes(n))) continue;
    seenDoc.add(d.id);
    items.push({
      sourceKind: 'organisation', sourceName: d.source_name, externalId: d.external_id, documentId: d.id, chunkId: p.id, title: d.title, url: null,
      publishedAt: d.published_at, jurisdiction: d.jurisdiction, studyType: d.study_type || 'Organisation document', qualityTier: 'organisation', qualityReason: QUALITY_TEXT.organisation,
      passage: p.text, passageStart: p.char_start, contentHash: d.content_hash, relevance: p.score, retrievalReason: 'from your organisation’s document library; mentions the medicine', lane: 'support',
      metadata: { section: p.section },
    });
    if (items.length >= 5) break;
  }
  return items;
}

/**
 * Gather all evidence. Returns { items, excluded, coverage, label }.
 */
export async function gatherEvidence(plan, ctx) {
  const out = { items: [], excluded: [], coverage: [], label: null, literatureHits: 0 };
  if (!plan.drugs[0]) return out;
  const { drugNames, phrases } = searchTerms(plan);
  const hlWords = [...drugNames, ...phrases];

  if (plan.sources.literature !== false) {
    try {
      const lit = await literature(plan, ctx);
      out.items.push(...lit.items);
      out.excluded.push(...lit.excluded);
      out.literatureHits = lit.hitTotal;
      out.coverage.push({ source: `Scientific literature (${lit.sourceName})`, status: 'searched', detail: `${lit.hitTotal.toLocaleString('en-US')} articles match; ${lit.screened} screened; ${lit.items.length} selected` });
    } catch (e) {
      out.coverage.push({ source: 'Scientific literature (PubMed and Europe PMC)', status: 'unavailable', detail: 'Neither could be reached during this run; no literature is included.' });
      if (!(e instanceof SourceUnavailable)) console.warn('[evidence] literature', e.message);
    }
  } else out.coverage.push({ source: 'Scientific literature', status: 'not selected', detail: 'Excluded by choice.' });

  if (plan.sources.labels !== false) {
    ctx.onProgress('Reading the current product label');
    try {
      const lab = await productLabel(plan, ctx);
      out.items.push(...lab.items);
      out.label = lab.label;
      out.coverage.push({ source: 'US product labels (DailyMed)', status: 'searched', detail: lab.label.found ? `Label effective ${lab.label.effective || 'date not stated'}` : 'No US label exists for this medicine (it may not be approved in the US)' });
    } catch (e) {
      out.coverage.push({ source: 'US product labels (DailyMed)', status: 'unavailable', detail: 'Could not be reached during this run.' });
    }
  }

  if (plan.sources.regulatory !== false) {
    const reg = regulatory(plan);
    out.items.push(...reg);
    out.coverage.push({ source: 'India regulatory actions (CDSCO, PvPI) and WHO alerts', status: 'searched', detail: reg.length ? `${reg.length} relevant action(s)` : 'No recorded actions for this medicine' });
  }

  if (plan.sources.organisation !== false) {
    const org = await organisationDocs(plan, ctx);
    out.items.push(...org);
    if (org.length) out.coverage.push({ source: 'Your organisation’s documents', status: 'searched', detail: `${org.length} relevant document(s)` });
  }

  for (const it of out.items) it.highlight = highlights(it.passage, hlWords);
  return out;
}

export const regulatoryActionsFor = (plan) => regulatory(plan).map((r) => ({ title: r.title, date: r.publishedAt, eventMatch: r.relevance === 1 }));

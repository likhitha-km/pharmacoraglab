import { fetchJson } from '../lib/fetcher.js';

/**
 * PubMed (US National Library of Medicine) — free public access, no key.
 * Results are mapped to the same shape as Europe PMC records so the rest of
 * the literature handling is shared.
 */
const BASE = process.env.PUBMED_BASE || 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const esc = (s) => String(s).replace(/["\\[\]]/g, '').trim();

export function buildQueries({ drugNames, eventPhrases, fromYear, toYear, india = true }) {
  const drugQ = `(${drugNames.map((d) => `"${esc(d)}"[tiab]`).join(' OR ')})`;
  const evQ = eventPhrases.length ? ` AND (${eventPhrases.slice(0, 8).map((e) => `"${esc(e)}"[tiab]`).join(' OR ')})` : ' AND (adverse[tiab] OR toxicity[tiab] OR safety[tiab])';
  const baseQ = `${drugQ}${evQ} AND ${fromYear}:${toYear}[dp] AND english[la]`;
  const qs = [
    { lane: 'support', label: 'Articles on the drug and the reaction', query: baseQ, pageSize: 20 },
    { lane: 'challenge', label: 'Articles reporting no or weaker association', pageSize: 12,
      query: `${baseQ} AND ("no association"[tiab] OR "not associated"[tiab] OR "no increased risk"[tiab] OR "no significant"[tiab] OR "not significantly"[tiab] OR "did not increase"[tiab] OR "similar risk"[tiab] OR "comparable risk"[tiab])` },
    { lane: 'design', label: 'Larger studies and reviews', pageSize: 10,
      query: `${baseQ} AND (meta-analysis[pt] OR systematic review[pt] OR review[pt] OR randomized controlled trial[pt] OR cohort[tiab] OR case-control[tiab])` },
  ];
  if (india) qs.push({ lane: 'india', label: 'Studies from India', pageSize: 10, query: `${baseQ} AND (India[tiab] OR Indian[tiab] OR India[ad])` });
  return qs;
}

export async function searchIds(query, pageSize) {
  const u = `${BASE}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${pageSize}&term=${encodeURIComponent(query)}`;
  const { data } = await fetchJson('pubmed', u, { timeoutMs: 20000 });
  return { hitCount: Number(data?.esearchresult?.count || 0), ids: data?.esearchresult?.idlist || [] };
}

const decode = (s) => String(s || '')
  .replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function parseArticles(xml) {
  const out = [];
  for (const block of String(xml).split('<PubmedArticle>').slice(1)) {
    const pick = (re) => (block.match(re) || [])[1];
    const pmid = pick(/<PMID[^>]*>(\d+)<\/PMID>/);
    if (!pmid) continue;
    const abstract = [...block.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)]
      .map((m) => { const label = (m[1].match(/Label="([^"]+)"/) || [])[1]; const t = decode(m[2]); return label ? `${label.charAt(0) + label.slice(1).toLowerCase()}: ${t}` : t; }).join(' ');
    const types = [...block.matchAll(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g)].map((m) => decode(m[1]));
    const year = pick(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/) || pick(/<MedlineDate>(\d{4})/) || pick(/<ArticleDate[^>]*>[\s\S]*?<Year>(\d{4})/);
    const authors = [...block.matchAll(/<Author[^>]*>[\s\S]*?<LastName>([\s\S]*?)<\/LastName>[\s\S]*?(?:<Initials>([\s\S]*?)<\/Initials>)?[\s\S]*?<\/Author>/g)].slice(0, 3).map((m) => `${decode(m[1])} ${decode(m[2] || '')}`.trim());
    out.push({
      id: pmid, pmid, source: 'MED',
      doi: decode(pick(/<ArticleId IdType="doi">([\s\S]*?)<\/ArticleId>/) || '') || null,
      title: decode(pick(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/) || pick(/<VernacularTitle>([\s\S]*?)<\/VernacularTitle>/) || 'Untitled article'),
      abstractText: abstract,
      pubYear: year || null,
      firstPublicationDate: year || null,
      journalInfo: { journal: { title: decode(pick(/<Journal>[\s\S]*?<Title>([\s\S]*?)<\/Title>/) || '') || null } },
      authorString: authors.length ? `${authors.join(', ')}${authors.length === 3 ? ' et al.' : ''}` : null,
      pubTypeList: { pubType: types },
      isOpenAccess: null,
    });
  }
  return out;
}

export async function fetchArticles(ids) {
  if (!ids.length) return [];
  const u = `${BASE}/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(',')}`;
  const { data } = await fetchJson('pubmed', u, { timeoutMs: 30000, as: 'text' });
  return parseArticles(data);
}

export const articleUrl = (r) => `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`;

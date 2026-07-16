import axios from 'axios';
import { hybridRetrieve } from '../rag/retriever.js';
import { COLLECTIONS } from '../rag/vectorStore.js';

const FDA_API_BASE = process.env.FDA_API_BASE || 'https://api.fda.gov/drug/event.json';

// ─── Collection Strategy ──────────────────────────────────────────────────────
function getCollectionsForStrategy(strategy) {
  const strategyMap = {
    faers: [COLLECTIONS.FAERS_REPORTS],
    cdsco: [COLLECTIONS.CDSCO_ALERTS],
    labels: [COLLECTIONS.DRUG_LABELS],
    who: [COLLECTIONS.WHO_VIGIBASE],
    all: Object.values(COLLECTIONS),
  };
  return strategyMap[strategy] || Object.values(COLLECTIONS);
}

// ─── Live FDA API Query ───────────────────────────────────────────────────────
async function fetchLiveFDAData(intent) {
  try {
    if (!intent.drugs || intent.drugs.length === 0) return null;

    const drug = intent.drugs[0];
    let searchTerm = `patient.drug.medicinalproduct:"${drug.toUpperCase()}"`;

    // Add ADR filter if specific types specified
    if (intent.adr_types && intent.adr_types.length > 0) {
      const adrSearch = intent.adr_types
        .slice(0, 2)
        .map((a) => `patient.reaction.reactionmeddrapt:"${a}"`)
        .join('+AND+');
      searchTerm += `+AND+(${adrSearch})`;
    }

    const countUrl = `${FDA_API_BASE}?search=${encodeURIComponent(searchTerm).replace(/%2B/g, '+')}&count=patient.reaction.reactionmeddrapt.exact&limit=10`;
    const resp = await axios.get(countUrl, { timeout: 10000 });

    const counts = resp.data?.results || [];
    const totalFDA = resp.data?.meta?.results?.total || 0;

    // Also get seriousness breakdown
    const seriousUrl = `${FDA_API_BASE}?search=${encodeURIComponent(searchTerm).replace(/%2B/g, '+')}&count=serious&limit=5`;
    const seriousResp = await axios.get(seriousUrl, { timeout: 8000 }).catch(() => ({ data: null }));
    const seriousCounts = seriousResp.data?.results || [];

    console.log(`[RetrievalAgent] FDA API: ${totalFDA} total reports for ${drug}`);

    return {
      drug,
      total_reports: totalFDA,
      top_reactions: counts.slice(0, 10).map((c) => ({
        term: c.term,
        count: c.count,
      })),
      seriousness_breakdown: seriousCounts,
      source: 'FDA FAERS Live API',
      retrieved_at: new Date().toISOString(),
    };
  } catch (err) {
    console.warn('[RetrievalAgent] Live FDA query failed:', err.message);
    return null;
  }
}

// ─── Retrieval Agent ──────────────────────────────────────────────────────────
/**
 * Retrieve evidence from vector store and live FDA API
 * @param {object} intent - Parsed query intent from QueryUnderstandingAgent
 * @returns {Promise<object>} - Combined retrieval results
 */
export async function retrieve(intent) {
  const startTime = Date.now();

  const collections = getCollectionsForStrategy(intent.retrieval_strategy);
  const queryText = intent.structured_query || intent.drugs?.join(' ') || '';

  // Run vector search and FDA live API in parallel
  const [vectorResult, liveResult] = await Promise.allSettled([
    hybridRetrieve(queryText, collections, 10, 0.0),
    fetchLiveFDAData(intent),
  ]);

  const vectorData = vectorResult.status === 'fulfilled'
    ? vectorResult.value
    : { chunks: [], totalFound: 0, retrievalTime: 0 };

  const liveData = liveResult.status === 'fulfilled'
    ? liveResult.value
    : null;

  const retrievalTime = Date.now() - startTime;

  return {
    vectorResults: vectorData.chunks,
    liveResults: liveData,
    totalFound: vectorData.totalFound,
    liveTotal: liveData?.total_reports || 0,
    collections: collections,
    retrievalTime,
  };
}

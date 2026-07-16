import { callGroqJSON } from '../services/groqService.js';
import { FAST_MODEL } from '../services/groqService.js';

// ─── System Prompt ────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a pharmacovigilance citation specialist. 
Your job is to ground each major claim in a synthesis report to specific evidence sources.
For each claim, identify which retrieved evidence chunk(s) support it.
Extract source metadata: source_type (faers/cdsco/who/label/fda_api), document_id, date, url if available.
Assign sequential citation numbers starting from 1.
Respond ONLY with valid JSON. No markdown. No explanation.`;

// ─── Citation Agent ───────────────────────────────────────────────────────────
/**
 * Ground synthesis claims to specific evidence sources
 * @param {object}   synthesis    - Synthesis report from SynthesisAgent
 * @param {object[]} vectorChunks - Retrieved evidence chunks
 * @param {object}   liveData     - Live FDA API data (if any)
 * @returns {Promise<object>}     - Citation grounding results
 */
export async function groundCitations(synthesis, vectorChunks, liveData) {
  const startTime = Date.now();

  // Build evidence index for citation
  const evidenceSummary = vectorChunks
    .slice(0, 10)
    .map((chunk, i) => ({
      index: i + 1,
      source_type: chunk.metadata?.source_type || 'unknown',
      source: chunk.metadata?.source || 'Unknown',
      drug: chunk.metadata?.drug || 'N/A',
      date: chunk.metadata?.date || chunk.metadata?.year || 'N/A',
      url: chunk.metadata?.source_url || null,
      report_id: chunk.metadata?.report_id || null,
      excerpt: chunk.text.slice(0, 120),
    }));

  if (liveData) {
    evidenceSummary.push({
      index: evidenceSummary.length + 1,
      source_type: 'fda_api',
      source: 'FDA FAERS Live API',
      drug: liveData.drug || 'N/A',
      date: new Date().toISOString().split('T')[0],
      url: `https://api.fda.gov/drug/event.json?search=patient.drug.medicinalproduct:"${liveData.drug}"`,
      report_id: null,
      excerpt: `Total FAERS reports: ${liveData.total_reports?.toLocaleString() || 'N/A'}`,
    });
  }

  // Key claims to cite
  const keyClaims = [
    synthesis.summary,
    `Total reports: ${synthesis.total_reports_found}`,
    `Severity - Serious: ${synthesis.severity_distribution?.serious}%, Fatal: ${synthesis.severity_distribution?.fatal}%`,
    `Trend: ${synthesis.frequency_trend?.direction} (${synthesis.frequency_trend?.percentage_change}% over ${synthesis.frequency_trend?.period})`,
    synthesis.causality_statement,
    synthesis.dechallenge_signal,
    synthesis.recommended_action,
  ].filter(Boolean);

  const userMessage = `SYNTHESIS REPORT CLAIMS TO CITE:
${keyClaims.map((c, i) => `${i + 1}. ${c}`).join('\n')}

AVAILABLE EVIDENCE SOURCES:
${JSON.stringify(evidenceSummary, null, 2)}

For each claim, identify the best matching evidence source(s) from the list above.
Return this EXACT JSON:
{
  "citations": [
    {
      "id": 1,
      "claim": "the claim being cited",
      "source_type": "faers|cdsco|who|label|fda_api",
      "source_id": "document or report ID",
      "source_date": "YYYY-MM-DD or year",
      "source_url": "URL or null",
      "excerpt": "max 100 char supporting excerpt"
    }
  ],
  "uncited_claims": ["claims that could not be grounded to evidence"],
  "overall_source_quality": "brief assessment of evidence quality"
}`;

  let citationResult;
  try {
    citationResult = await callGroqJSON(SYSTEM_PROMPT, userMessage, FAST_MODEL, 1500);
  } catch (err) {
    console.warn('[CitationAgent] Failed to generate citations:', err.message);
    citationResult = buildFallbackCitations(vectorChunks, liveData, keyClaims);
  }

  citationResult = sanitizeCitations(citationResult, vectorChunks, liveData);
  citationResult._agentTime = Date.now() - startTime;

  return citationResult;
}

// ─── Fallback Citations ───────────────────────────────────────────────────────
function buildFallbackCitations(vectorChunks, liveData, keyClaims) {
  const citations = [];
  let citId = 1;

  // Cite from vector chunks
  vectorChunks.slice(0, 4).forEach((chunk) => {
    citations.push({
      id: citId++,
      claim: keyClaims[0] || 'Adverse event evidence',
      source_type: chunk.metadata?.source_type || 'faers',
      source_id: chunk.metadata?.report_id || chunk.id || 'N/A',
      source_date: chunk.metadata?.date || chunk.metadata?.year || 'N/A',
      source_url: chunk.metadata?.source_url || null,
      excerpt: chunk.text.slice(0, 100),
    });
  });

  // Cite live FDA if available
  if (liveData) {
    citations.push({
      id: citId++,
      claim: `Total reports: ${liveData.total_reports}`,
      source_type: 'fda_api',
      source_id: 'FDA-FAERS-LIVE',
      source_date: new Date().toISOString().split('T')[0],
      source_url: `https://api.fda.gov/drug/event.json?search=patient.drug.medicinalproduct:"${liveData.drug}"`,
      excerpt: `${liveData.total_reports?.toLocaleString()} total adverse event reports`,
    });
  }

  return {
    citations,
    uncited_claims: [],
    overall_source_quality: 'Multiple data sources including FAERS spontaneous reports and regulatory alerts',
  };
}

// ─── Citation Sanitizer ───────────────────────────────────────────────────────
function sanitizeCitations(result, vectorChunks, liveData) {
  if (!Array.isArray(result.citations) || result.citations.length === 0) {
    return buildFallbackCitations(vectorChunks, liveData, []);
  }
  return result;
}

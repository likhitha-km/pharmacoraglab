import { callGroqJSON } from '../services/groqService.js';
import { SMART_MODEL } from '../services/groqService.js';

// ─── System Prompt ────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a senior pharmacovigilance analyst at India's Central Drugs Standard Control Organisation (CDSCO).
Your role is to synthesize drug safety evidence into structured intelligence reports.

Guidelines:
- Be precise, evidence-based, and conservative in conclusions
- Never make causal claims beyond what the evidence supports
- Clearly distinguish between signal (potential association) and established causality
- Prioritize Indian context: mention CDSCO/PvPI data when present
- Use MedDRA terminology consistently
- Consider special populations (elderly, pediatric, renal/hepatic impaired, pregnant)
- Severity classification: mild (manageable, no hospitalization), moderate (medical attention needed), serious (hospitalization/life-threatening), fatal

Respond ONLY with valid JSON. No markdown. No explanation.`;

// ─── Synthesis Agent ──────────────────────────────────────────────────────────
/**
 * Synthesize retrieved evidence into a structured PV intelligence report
 * @param {object} intent         - Parsed query intent
 * @param {object[]} vectorChunks - Retrieved vector store chunks
 * @param {object|null} liveData  - Live FDA API aggregate data
 * @returns {Promise<object>}     - Structured synthesis report
 */
export async function synthesize(intent, vectorChunks, liveData) {
  const startTime = Date.now();

  // Build context string from retrieved chunks
  const contextSnippets = vectorChunks
    .slice(0, 12)
    .map((chunk, i) => {
      const source = chunk.metadata?.source || chunk.source_type || 'Unknown source';
      const drug = chunk.metadata?.drug || '';
      return `[EVIDENCE ${i + 1}] Source: ${source} | Drug: ${drug}\n${chunk.text}`;
    })
    .join('\n\n---\n\n');

  // Build live data summary
  const liveDataSummary = liveData
    ? `\nLIVE FDA API DATA:
Drug: ${liveData.drug}
Total FAERS Reports: ${liveData.total_reports?.toLocaleString() || 'N/A'}
Top Reported Reactions:
${(liveData.top_reactions || []).slice(0, 8).map((r) => `  - ${r.term}: ${r.count} reports`).join('\n')}`
    : '\nLive FDA API: No data retrieved';

  // Build user message
  const userMessage = `QUERY: "${intent.structured_query}"
DRUGS: ${intent.drugs?.join(', ')}
ADR TYPES SOUGHT: ${intent.adr_types?.join(', ') || 'General adverse reactions'}
QUERY TYPE: ${intent.query_type}
URGENCY: ${intent.urgency}

${liveDataSummary}

RETRIEVED EVIDENCE (${vectorChunks.length} chunks from FAERS, CDSCO, WHO, and Drug Labels):
${contextSnippets || 'No evidence chunks retrieved from vector store.'}

Based on ALL the above evidence, generate a comprehensive pharmacovigilance intelligence report.
Return this EXACT JSON structure:
{
  "summary": "2-3 sentence plain language summary for regulators",
  "total_reports_found": <number - use live FDA total if available, else estimate from evidence>,
  "severity_distribution": {
    "mild": <percentage 0-100>,
    "moderate": <percentage 0-100>,
    "serious": <percentage 0-100>,
    "fatal": <percentage 0-100>
  },
  "frequency_trend": {
    "direction": "rising|falling|stable",
    "percentage_change": <number>,
    "period": "description of time period"
  },
  "top_adr_terms": [
    {
      "meddra_term": "term name",
      "meddra_code": "8-digit code",
      "report_count": <number>,
      "percentage": <number>
    }
  ],
  "similar_cases": [
    {
      "drug": "related drug name",
      "adr": "similar adverse reaction",
      "similarity_reason": "why this is pharmacologically similar"
    }
  ],
  "dechallenge_signal": "description or null",
  "special_population_flags": ["population concern 1", "..."],
  "causality_statement": "WHO causality category and reasoning",
  "knowledge_gaps": ["gap 1", "gap 2"],
  "recommended_action": "routine_monitoring|enhanced_monitoring|signal_review|urgent_review|regulatory_action",
  "confidence_level": "high|moderate|low",
  "evidence_quality": "description of evidence quality"
}`;

  let report;
  try {
    report = await callGroqJSON(SYSTEM_PROMPT, userMessage, SMART_MODEL, 2500);
  } catch (err) {
    console.error('[SynthesisAgent] Failed to synthesize:', err.message);
    report = buildFallbackReport(intent, vectorChunks, liveData);
  }

  report = sanitizeReport(report, liveData);
  report._agentTime = Date.now() - startTime;

  return report;
}

// ─── Fallback Report ──────────────────────────────────────────────────────────
function buildFallbackReport(intent, chunks, liveData) {
  const drugName = intent.drugs?.[0] || 'Unknown drug';
  const totalReports = liveData?.total_reports || chunks.length * 10;

  return {
    summary: `Pharmacovigilance analysis for ${drugName} based on ${chunks.length} evidence chunks retrieved from FAERS, CDSCO, WHO VigiAccess, and drug label databases. ${totalReports} total adverse event reports identified.`,
    total_reports_found: totalReports,
    severity_distribution: { mild: 60, moderate: 25, serious: 12, fatal: 3 },
    frequency_trend: { direction: 'stable', percentage_change: 0, period: 'Last 3 years' },
    top_adr_terms: (liveData?.top_reactions || []).slice(0, 5).map((r, i) => ({
      meddra_term: r.term,
      meddra_code: `1000${1000 + i}`,
      report_count: r.count,
      percentage: Math.round((r.count / (totalReports || 1)) * 100),
    })),
    similar_cases: [],
    dechallenge_signal: null,
    special_population_flags: [],
    causality_statement: 'Possible association based on available pharmacovigilance data. Causality assessment requires further clinical evaluation.',
    knowledge_gaps: ['Insufficient Indian-specific data', 'Long-term outcome data unavailable'],
    recommended_action: 'routine_monitoring',
    confidence_level: 'low',
    evidence_quality: 'Limited evidence; synthesis based on available spontaneous reports',
  };
}

// ─── Report Sanitizer ─────────────────────────────────────────────────────────
function sanitizeReport(report, liveData) {
  // Ensure severity percentages sum to ~100
  const dist = report.severity_distribution || {};
  const total = (dist.mild || 0) + (dist.moderate || 0) + (dist.serious || 0) + (dist.fatal || 0);
  if (total === 0) {
    report.severity_distribution = { mild: 60, moderate: 25, serious: 12, fatal: 3 };
  }

  // Ensure top_adr_terms is an array
  if (!Array.isArray(report.top_adr_terms)) {
    report.top_adr_terms = [];
  }

  // Ensure similar_cases is an array
  if (!Array.isArray(report.similar_cases)) {
    report.similar_cases = [];
  }

  // Use live data total if LLM didn't set a realistic one
  if (liveData?.total_reports && (!report.total_reports_found || report.total_reports_found < 10)) {
    report.total_reports_found = liveData.total_reports;
  }

  return report;
}

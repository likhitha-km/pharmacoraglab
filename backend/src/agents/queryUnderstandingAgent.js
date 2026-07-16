import { callGroqJSON } from '../services/groqService.js';
import { FAST_MODEL } from '../services/groqService.js';

// ─── System Prompt ────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a pharmacovigilance query parser for India's drug safety surveillance system.
Parse the user query into a structured JSON object for downstream processing.

Identify and extract:
- drug name(s) mentioned or implied
- ADR types sought (e.g., hepatotoxicity, tendon rupture, cardiac events)
- query type from: signal_detection, severity_analysis, frequency_trend, case_lookup, drug_comparison, literature_search, safety_alert_check
- MedDRA terms that best describe the ADR(s) sought
- special populations mentioned (e.g., pediatric, elderly, pregnant, renal impairment)
- time range if mentioned (e.g., "last 3 years", "2020-2023")
- urgency level: "routine" (standard monitoring), "urgent" (emerging signal), "critical" (immediate safety concern)
- retrieval strategy: "faers" (FDA reports only), "cdsco" (India alerts only), "labels" (drug labels only), "who" (WHO data only), or "all" (comprehensive search)
- a refined structured_query string (optimized for semantic search)

Respond ONLY with valid JSON. No markdown. No explanation. No code fences.
Example output format:
{
  "drugs": ["metformin"],
  "adr_types": ["hepatotoxicity", "liver toxicity"],
  "query_type": "severity_analysis",
  "meddra_terms_suggested": ["Hepatotoxicity", "Liver injury", "Drug-induced liver injury"],
  "special_populations": [],
  "time_range": null,
  "urgency": "routine",
  "retrieval_strategy": "all",
  "structured_query": "metformin adverse drug reactions hepatotoxicity liver toxicity severity reports"
}`;

// ─── Query Understanding Agent ────────────────────────────────────────────────
/**
 * Parse a natural language pharmacovigilance query into structured intent
 * @param {string} rawQuery - User's natural language query
 * @returns {Promise<object>} - Structured intent object
 */
export async function parseQuery(rawQuery) {
  const startTime = Date.now();

  let intent;
  try {
    intent = await callGroqJSON(SYSTEM_PROMPT, rawQuery, FAST_MODEL, 800);
  } catch (err) {
    console.warn('[QueryAgent] LLM parse failed, using fallback heuristics:', err.message);
    intent = buildFallbackIntent(rawQuery);
  }

  // Validate and sanitize output
  intent = sanitizeIntent(intent, rawQuery);
  intent._agentTime = Date.now() - startTime;

  return intent;
}

// ─── Fallback Intent Builder ──────────────────────────────────────────────────
function buildFallbackIntent(query) {
  const lowerQuery = query.toLowerCase();

  // Simple drug detection
  const KNOWN_DRUGS = ['metformin', 'amoxicillin', 'atorvastatin', 'paracetamol',
    'aspirin', 'ciprofloxacin', 'omeprazole', 'metoprolol', 'amlodipine', 'azithromycin'];
  const drugs = KNOWN_DRUGS.filter((d) => lowerQuery.includes(d));

  // Simple query type detection
  let query_type = 'signal_detection';
  if (lowerQuery.includes('compar')) query_type = 'drug_comparison';
  else if (lowerQuery.includes('trend') || lowerQuery.includes('over time')) query_type = 'frequency_trend';
  else if (lowerQuery.includes('alert') || lowerQuery.includes('cdsco')) query_type = 'safety_alert_check';
  else if (lowerQuery.includes('severe') || lowerQuery.includes('fatal')) query_type = 'severity_analysis';

  // Urgency detection
  let urgency = 'routine';
  if (lowerQuery.includes('fatal') || lowerQuery.includes('death') || lowerQuery.includes('critical')) {
    urgency = 'critical';
  } else if (lowerQuery.includes('urgent') || lowerQuery.includes('serious')) {
    urgency = 'urgent';
  }

  return {
    drugs: drugs.length > 0 ? drugs : [query.split(' ')[0]],
    adr_types: [],
    query_type,
    meddra_terms_suggested: [],
    special_populations: [],
    time_range: null,
    urgency,
    retrieval_strategy: 'all',
    structured_query: query,
  };
}

// ─── Intent Sanitizer ─────────────────────────────────────────────────────────
function sanitizeIntent(intent, rawQuery) {
  return {
    drugs: Array.isArray(intent.drugs) ? intent.drugs : [],
    adr_types: Array.isArray(intent.adr_types) ? intent.adr_types : [],
    query_type: intent.query_type || 'signal_detection',
    meddra_terms_suggested: Array.isArray(intent.meddra_terms_suggested) ? intent.meddra_terms_suggested : [],
    special_populations: Array.isArray(intent.special_populations) ? intent.special_populations : [],
    time_range: intent.time_range || null,
    urgency: ['routine', 'urgent', 'critical'].includes(intent.urgency) ? intent.urgency : 'routine',
    retrieval_strategy: ['faers', 'cdsco', 'labels', 'who', 'all'].includes(intent.retrieval_strategy)
      ? intent.retrieval_strategy
      : 'all',
    structured_query: intent.structured_query || rawQuery,
  };
}

import { callGroqJSON } from '../services/groqService.js';
import { FAST_MODEL } from '../services/groqService.js';

// ─── System Prompt ────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a pharmacovigilance safety triage specialist at India's PvPI (Pharmacovigilance Programme of India).
Your role is to identify if a query or its evidence represents an IMMEDIATE safety concern requiring urgent escalation.

Assess for:
1. Fatal outcomes exceeding 5% of reports
2. Serious/life-threatening ADRs as the primary signal
3. Drug under active recall or regulatory review
4. Previously uncharacterized/unlabeled ADR detected
5. Pediatric safety signal
6. Signal in pregnant women
7. Evidence of deliberate misuse/overdose pattern

Urgency levels:
- routine: Standard pharmacovigilance monitoring, no immediate action needed
- urgent: Emerging safety signal, requires expedited review within 7 days
- critical: Immediate safety concern, requires notification to CDSCO/PvPI within 24 hours

Respond ONLY with valid JSON. No markdown. No explanation.`;

// ─── Safety Triage Agent ──────────────────────────────────────────────────────
/**
 * Assess if query results represent an immediate safety concern
 * @param {object}   intent    - Parsed query intent
 * @param {object}   synthesis - Synthesis report
 * @param {object[]} chunks    - Retrieved evidence chunks
 * @returns {Promise<object>}  - Safety triage assessment
 */
export async function assessSafety(intent, synthesis, chunks) {
  const startTime = Date.now();

  // Quick rule-based checks (before calling LLM)
  const fatalPercentage = synthesis?.severity_distribution?.fatal || 0;
  const seriousPercentage = synthesis?.severity_distribution?.serious || 0;
  const recommendedAction = synthesis?.recommended_action || 'routine_monitoring';

  // Check for CDSCO alerts in retrieved evidence
  const hasCDSCOAlert = chunks.some((c) => c.metadata?.source_type === 'cdsco');
  const hasDrugRecall = chunks.some((c) => c.metadata?.alert_type === 'drug_recall' || c.text?.toLowerCase().includes('recall') || c.text?.toLowerCase().includes('banned') || c.text?.toLowerCase().includes('withdrawn'));

  // Build concise summary for LLM
  const userMessage = `QUERY: "${intent.structured_query}"
DRUG(S): ${intent.drugs?.join(', ')}
QUERY URGENCY (from intent): ${intent.urgency}

SYNTHESIS RESULTS:
- Total reports: ${synthesis?.total_reports_found || 0}
- Fatal outcomes: ${fatalPercentage}%
- Serious outcomes: ${seriousPercentage}%
- Recommended action: ${recommendedAction}
- Frequency trend: ${synthesis?.frequency_trend?.direction || 'unknown'} (${synthesis?.frequency_trend?.percentage_change || 0}%)
- Causality statement: ${synthesis?.causality_statement || 'N/A'}
- Special population flags: ${synthesis?.special_population_flags?.join(', ') || 'None'}
- Knowledge gaps: ${synthesis?.knowledge_gaps?.slice(0, 2).join(', ') || 'None'}

EVIDENCE SOURCES: ${[...new Set(chunks.map((c) => c.metadata?.source_type))].join(', ')}
CDSCO ALERT EXISTS: ${hasCDSCOAlert}
DRUG RECALL/BAN FOUND: ${hasDrugRecall}

ADR TYPES IN QUERY: ${intent.adr_types?.join(', ') || 'general'}

Return this EXACT JSON:
{
  "is_safety_critical": <true|false>,
  "urgency_level": "routine|urgent|critical",
  "trigger_reasons": ["reason 1", "reason 2"],
  "recommended_escalation": "specific action for CDSCO/PvPI or null if routine",
  "pvpi_relevant": <true if Indian pharmacovigilance programme should be notified>,
  "cdsco_alert_exists": <true|false>
}`;

  let triageResult;
  try {
    triageResult = await callGroqJSON(SYSTEM_PROMPT, userMessage, FAST_MODEL, 600);
  } catch (err) {
    console.warn('[TriageAgent] LLM triage failed, using rule-based fallback:', err.message);
    triageResult = ruleBasedTriage(fatalPercentage, seriousPercentage, hasCDSCOAlert, hasDrugRecall, intent);
  }

  // Ensure CDSCO alert field is accurate
  triageResult.cdsco_alert_exists = hasCDSCOAlert;
  triageResult._agentTime = Date.now() - startTime;

  return triageResult;
}

// ─── Rule-Based Fallback ──────────────────────────────────────────────────────
function ruleBasedTriage(fatalPct, seriousPct, hasCDSCO, hasDrugRecall, intent) {
  const isCritical =
    fatalPct > 5 ||
    hasDrugRecall ||
    intent.urgency === 'critical' ||
    (intent.adr_types || []).some((a) =>
      ['death', 'fatal', 'anaphylaxis', 'cardiac arrest', 'hepatic failure'].some((t) =>
        a.toLowerCase().includes(t)
      )
    );

  const isUrgent =
    seriousPct > 20 ||
    hasCDSCO ||
    intent.urgency === 'urgent' ||
    fatalPct > 2;

  const urgency = isCritical ? 'critical' : isUrgent ? 'urgent' : 'routine';
  const isSafetyCritical = isCritical || isUrgent;

  const reasons = [];
  if (fatalPct > 5) reasons.push(`Fatal outcomes ${fatalPct}% exceed 5% threshold`);
  if (seriousPct > 20) reasons.push(`Serious outcomes ${seriousPct}% indicate significant risk`);
  if (hasDrugRecall) reasons.push('Drug recall or regulatory ban detected in evidence');
  if (hasCDSCO) reasons.push('CDSCO safety alert exists for this drug');
  if (reasons.length === 0) reasons.push('Standard pharmacovigilance monitoring applies');

  return {
    is_safety_critical: isSafetyCritical,
    urgency_level: urgency,
    trigger_reasons: reasons,
    recommended_escalation: isCritical
      ? 'Immediate notification to CDSCO and PvPI. Initiate expedited signal assessment. Consider public health advisory.'
      : isUrgent
      ? 'Expedited review by PvPI within 7 days. Update signal database. Notify relevant ADR Monitoring Centre.'
      : null,
    pvpi_relevant: isSafetyCritical,
    cdsco_alert_exists: hasCDSCO,
  };
}

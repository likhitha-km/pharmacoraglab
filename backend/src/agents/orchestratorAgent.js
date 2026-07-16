import { parseQuery } from './queryUnderstandingAgent.js';
import { retrieve } from './retrievalAgent.js';
import { synthesize } from './synthesisAgent.js';
import { groundCitations } from './citationAgent.js';
import { assessSafety } from './triageAgent.js';

// ─── Orchestrator Agent ───────────────────────────────────────────────────────

/**
 * Main orchestration pipeline: routes query through all 6 agents
 * @param {string} rawQuery  - User's natural language query
 * @param {object} options   - Optional overrides (collections, topK)
 * @returns {Promise<object>} - Complete structured PV intelligence response
 */
export async function orchestrate(rawQuery, options = {}) {
  const globalStart = Date.now();
  const agentTrace = [];

  const addTrace = (name, status, logLine, timeTaken = null) => {
    agentTrace.push({ name, status, logLine, timeTaken, timestamp: Date.now() });
  };

  console.log(`\n[Orchestrator] Processing query: "${rawQuery}"`);

  // ─── Agent 1: Query Understanding ─────────────────────────────────────────
  addTrace('Query Parser', 'running', 'Parsing query intent and extracting pharmacovigilance parameters...');
  let intent;
  try {
    intent = await parseQuery(rawQuery);
    addTrace(
      'Query Parser',
      'complete',
      `Identified drugs: [${intent.drugs?.join(', ')}] | Type: ${intent.query_type} | Urgency: ${intent.urgency}`,
      intent._agentTime
    );
    console.log('[Orchestrator] Intent parsed:', intent.query_type, '|', intent.drugs?.join(', '));
  } catch (err) {
    addTrace('Query Parser', 'error', `Failed: ${err.message}`, 0);
    console.error('[Orchestrator] Query understanding failed:', err.message);
    intent = { drugs: [], query_type: 'signal_detection', urgency: 'routine', retrieval_strategy: 'all', structured_query: rawQuery };
  }

  // ─── Agent 2: Retrieval ────────────────────────────────────────────────────
  addTrace('Retrieval Engine', 'running', `Searching ${intent.retrieval_strategy === 'all' ? '4 databases' : intent.retrieval_strategy} + live FDA API in parallel...`);
  let retrievalResult;
  try {
    retrievalResult = await retrieve(intent);
    const vectorCount = retrievalResult.vectorResults?.length || 0;
    const liveTotal = retrievalResult.liveResults?.total_reports || 0;
    addTrace(
      'Retrieval Engine',
      'complete',
      `Found ${vectorCount} vector chunks + ${liveTotal.toLocaleString()} live FDA reports across ${retrievalResult.collections?.length} collections`,
      retrievalResult.retrievalTime
    );
    console.log(`[Orchestrator] Retrieved ${vectorCount} chunks, ${liveTotal} live reports`);
  } catch (err) {
    addTrace('Retrieval Engine', 'error', `Failed: ${err.message}`, 0);
    console.error('[Orchestrator] Retrieval failed:', err.message);
    retrievalResult = { vectorResults: [], liveResults: null, totalFound: 0, retrievalTime: 0 };
  }

  // ─── Agent 3: Synthesis ────────────────────────────────────────────────────
  addTrace('Evidence Synthesizer', 'running', 'Analyzing evidence with senior PV analyst reasoning (70B model)...');
  let synthesis;
  try {
    synthesis = await synthesize(intent, retrievalResult.vectorResults, retrievalResult.liveResults);
    addTrace(
      'Evidence Synthesizer',
      'complete',
      `Generated report: ${synthesis.total_reports_found?.toLocaleString()} reports | Action: ${synthesis.recommended_action} | Confidence: ${synthesis.confidence_level}`,
      synthesis._agentTime
    );
    console.log(`[Orchestrator] Synthesis complete: ${synthesis.recommended_action}, confidence: ${synthesis.confidence_level}`);
  } catch (err) {
    addTrace('Evidence Synthesizer', 'error', `Failed: ${err.message}`, 0);
    console.error('[Orchestrator] Synthesis failed:', err.message);
    synthesis = { summary: 'Analysis failed. Please retry.', total_reports_found: 0, severity_distribution: {}, recommended_action: 'routine_monitoring', confidence_level: 'low' };
  }

  // ─── Agent 4: Citation ─────────────────────────────────────────────────────
  let citationResult;
  if (options.skipCitation) {
    addTrace('Citation Checker', 'complete', 'Skipped (optimized comparison workflow)', 0);
    citationResult = { citations: [], uncited_claims: [], overall_source_quality: 'N/A' };
  } else {
    addTrace('Citation Checker', 'running', 'Grounding claims to source documents with full attribution...');
    try {
      citationResult = await groundCitations(synthesis, retrievalResult.vectorResults, retrievalResult.liveResults);
      const citCount = citationResult.citations?.length || 0;
      addTrace(
        'Citation Checker',
        'complete',
        `Generated ${citCount} citations | Uncited claims: ${citationResult.uncited_claims?.length || 0} | Quality: ${citationResult.overall_source_quality?.slice(0, 60)}...`,
        citationResult._agentTime
      );
      console.log(`[Orchestrator] Citations: ${citCount} generated`);
    } catch (err) {
      addTrace('Citation Checker', 'error', `Failed: ${err.message}`, 0);
      citationResult = { citations: [], uncited_claims: [], overall_source_quality: 'N/A' };
    }
  }

  // ─── Agent 5: Safety Triage ────────────────────────────────────────────────
  let triageResult;
  if (options.skipTriage) {
    addTrace('Safety Triage', 'complete', 'Skipped (optimized comparison workflow)', 0);
    triageResult = { is_safety_critical: false, urgency_level: 'routine', trigger_reasons: [], recommended_escalation: null, pvpi_relevant: false, cdsco_alert_exists: false };
  } else {
    addTrace('Safety Triage', 'running', 'Assessing safety criticality for CDSCO/PvPI escalation...');
    try {
      triageResult = await assessSafety(intent, synthesis, retrievalResult.vectorResults);
      const status = triageResult.is_safety_critical
        ? `SAFETY CRITICAL — Urgency: ${triageResult.urgency_level?.toUpperCase()}`
        : `No immediate escalation needed — ${triageResult.urgency_level} monitoring`;
      addTrace(
        'Safety Triage',
        triageResult.is_safety_critical ? 'warning' : 'complete',
        status,
        triageResult._agentTime
      );
      console.log(`[Orchestrator] Triage: critical=${triageResult.is_safety_critical}, urgency=${triageResult.urgency_level}`);
    } catch (err) {
      addTrace('Safety Triage', 'error', `Failed: ${err.message}`, 0);
      triageResult = { is_safety_critical: false, urgency_level: 'routine', trigger_reasons: [], recommended_escalation: null, pvpi_relevant: false, cdsco_alert_exists: false };
    }
  }

  const processingTime = Date.now() - globalStart;
  console.log(`[Orchestrator] Total processing time: ${processingTime}ms`);

  // ─── Build Final Response ──────────────────────────────────────────────────
  return {
    query: rawQuery,
    intent,
    answer: synthesis,
    evidence: retrievalResult.vectorResults.map((chunk) => ({
      id: chunk.id,
      text: chunk.text,
      metadata: chunk.metadata,
      relevanceScore: chunk.relevanceScore,
      collection: chunk.collection,
      source_type: chunk.source_type || chunk.metadata?.source_type,
    })),
    liveData: retrievalResult.liveResults,
    citations: citationResult.citations || [],
    citationMeta: {
      uncitedClaims: citationResult.uncited_claims || [],
      sourceQuality: citationResult.overall_source_quality || 'N/A',
    },
    agentTrace: agentTrace.map((t) => ({ ...t })), // Clean copy
    processingTime,
    isSafetyCritical: triageResult.is_safety_critical,
    triageOutput: triageResult,
    meta: {
      totalChunksRetrieved: retrievalResult.vectorResults.length,
      collectionsSearched: retrievalResult.collections,
      liveReportsTotal: retrievalResult.liveResults?.total_reports || 0,
    },
  };
}

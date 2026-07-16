import React, { useState } from 'react';
import { jsPDF } from 'jspdf';
import { motion } from 'framer-motion';
import {
  AlertTriangle, Shield, FileText, Activity,
  TrendingUp, BookOpen, List, Clock, Database,
  ChevronDown, ChevronUp, CheckCircle, Download,
  Languages, MessageSquare, Send
} from 'lucide-react';
import SeverityChart from './SeverityChart';
import TrendChart from './TrendChart';
import EvidenceCard from './EvidenceCard';
import SourceCitation from './SourceCitation';
import AutoEscalationToast from './AutoEscalationToast';
import FollowUpChat from './FollowUpChat';

const ACTION_CONFIG = {
  routine_monitoring: { label: 'Routine Monitoring', class: 'badge-success', icon: CheckCircle },
  enhanced_monitoring: { label: 'Enhanced Monitoring', class: 'badge-primary', icon: Activity },
  signal_review: { label: 'Signal Review', class: 'badge-warning', icon: AlertTriangle },
  urgent_review: { label: 'Urgent Review', class: 'badge-error', icon: AlertTriangle },
  regulatory_action: { label: 'Regulatory Action', class: 'badge-error', icon: Shield },
};

const CONFIDENCE_COLORS = {
  high: 'var(--color-success)',
  moderate: 'var(--color-warning)',
  low: 'var(--color-error)',
};

// ─── Stat Card ────────────────────────────────────────────────────────────────
function StatCard({ label, value, icon: Icon, color, sub }) {
  return (
    <div className="card card-body" style={{ textAlign: 'center' }}>
      {Icon && <Icon size={20} color={color || 'var(--color-primary)'} style={{ margin: '0 auto 8px' }} />}
      <div style={{
        fontFamily: 'var(--font-display)',
        fontSize: '2rem',
        fontWeight: 700,
        color: color || 'var(--color-primary)',
        lineHeight: 1,
      }}>
        {value}
      </div>
      <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', marginTop: '4px', fontWeight: 500 }}>
        {label}
      </div>
      {sub && (
        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: '2px' }}>
          {sub}
        </div>
      )}
    </div>
  );
}

// ─── Section Header ───────────────────────────────────────────────────────────
function SectionHeader({ icon: Icon, title, count }) {
  return (
    <div className="flex items-center gap-2" style={{ marginBottom: '16px' }}>
      <Icon size={18} color="var(--color-primary)" />
      <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.1rem', fontWeight: 600 }}>{title}</h3>
      {count != null && (
        <span style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '0.75rem',
          background: 'var(--color-primary-light)',
          color: 'var(--color-primary)',
          padding: '2px 8px',
          borderRadius: 'var(--radius-full)',
          fontWeight: 600,
        }}>
          {count}
        </span>
      )}
    </div>
  );
}

// ─── ADR Terms Table ──────────────────────────────────────────────────────────
function ADRTable({ terms }) {
  if (!terms || terms.length === 0) return null;

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
        <thead>
          <tr style={{ borderBottom: '2px solid var(--color-border)' }}>
            <th style={{ textAlign: 'left', padding: '8px 12px', color: 'var(--color-text-secondary)', fontWeight: 600, fontSize: '0.8125rem' }}>MedDRA Term</th>
            <th style={{ textAlign: 'left', padding: '8px 12px', color: 'var(--color-text-secondary)', fontWeight: 600, fontSize: '0.8125rem' }}>Code</th>
            <th style={{ textAlign: 'right', padding: '8px 12px', color: 'var(--color-text-secondary)', fontWeight: 600, fontSize: '0.8125rem' }}>Reports</th>
            <th style={{ textAlign: 'right', padding: '8px 12px', color: 'var(--color-text-secondary)', fontWeight: 600, fontSize: '0.8125rem' }}>%</th>
          </tr>
        </thead>
        <tbody>
          {terms.map((term, i) => (
            <tr key={i} style={{ borderBottom: '1px solid var(--color-border-light)' }}>
              <td style={{ padding: '10px 12px', fontWeight: 500, color: 'var(--color-text)' }}>{term.meddra_term}</td>
              <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--color-primary)' }}>
                {term.meddra_code || '—'}
              </td>
              <td style={{ padding: '10px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                {(term.report_count || 0).toLocaleString()}
              </td>
              <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                <div className="flex items-center justify-end gap-2">
                  <div style={{ width: 40, height: 6, background: 'var(--color-border)', borderRadius: 'var(--radius-full)', overflow: 'hidden' }}>
                    <div style={{ width: `${term.percentage || 0}%`, height: '100%', background: 'var(--color-primary)', borderRadius: 'var(--radius-full)' }} />
                  </div>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--color-primary)', minWidth: '36px', textAlign: 'right' }}>
                    {(term.percentage || 0).toFixed(1)}%
                  </span>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Main ResultPanel ─────────────────────────────────────────────────────────
export default function ResultPanel({ result }) {
  const [showAllEvidence, setShowAllEvidence] = useState(false);
  
  // Feature 3: Translation
  const [translatedSummary, setTranslatedSummary] = useState(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [showHindi, setShowHindi] = useState(false);

  if (!result) return null;

  const { answer, evidence = [], citations = [], citationMeta = {}, isSafetyCritical, triageOutput, meta = {}, processingTime } = result;

  if (!answer) return null;

  const actionConfig = ACTION_CONFIG[answer.recommended_action] || ACTION_CONFIG.routine_monitoring;
  const ActionIcon = actionConfig.icon;
  const confidenceColor = CONFIDENCE_COLORS[answer.confidence_level] || 'var(--color-text-muted)';

  const visibleEvidence = showAllEvidence ? evidence : evidence.slice(0, 4);

  const handleTranslate = async () => {
    if (translatedSummary) {
      setShowHindi(!showHindi);
      return;
    }
    setIsTranslating(true);
    try {
      const res = await fetch('http://localhost:4000/api/query/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: answer.summary })
      });
      const data = await res.json();
      if (data.translation) {
        setTranslatedSummary(data.translation);
        setShowHindi(true);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleExportPvPI = () => {
    const doc = new jsPDF();
    const margin = 15;
    let y = 20;

    const addText = (text, size, bold = false) => {
      doc.setFontSize(size);
      doc.setFont("helvetica", bold ? "bold" : "normal");
      
      const lines = doc.splitTextToSize(text, 180);
      for (const line of lines) {
        if (y > 280) {
          doc.addPage();
          y = 20;
        }
        doc.text(line, margin, y);
        y += size * 0.45; // Line spacing
      }
      y += 2; // Paragraph spacing
    };

    addText("PHARMACOVIGILANCE PROGRAMME OF INDIA (PvPI)", 16, true);
    addText("SIGNAL DETECTION REPORT", 14, true);
    y += 5;
    
    addText(`Date Generated: ${new Date().toLocaleDateString()}`, 11);
    addText(`Drugs Analyzed: ${result.intent?.drugs?.join(', ') || 'N/A'}`, 11);
    addText(`Query Type: ${result.intent?.query_type?.replace(/_/g, ' ') || 'N/A'}`, 11);
    y += 5;

    addText("1. EXECUTIVE SUMMARY", 12, true);
    addText(answer.summary, 10);
    y += 3;

    addText("2. QUANTITATIVE ANALYSIS", 12, true);
    addText(`• Total Adverse Event Reports Analyzed: ${answer.total_reports_found || 0}`, 10);
    addText("• Data Sources: FAERS, CDSCO, WHO VigiAccess, Drug Labels", 10);
    addText(`• Fatal Outcomes: ${answer.severity_distribution?.fatal || 0}%`, 10);
    addText(`• Serious Outcomes: ${answer.severity_distribution?.serious || 0}%`, 10);
    addText(`• Frequency Trend: ${answer.frequency_trend?.direction || 'Unknown'} (${answer.frequency_trend?.percentage_change || 0}%)`, 10);
    y += 3;

    addText("3. TOP ADVERSE REACTIONS (MedDRA)", 12, true);
    if (answer.top_adr_terms?.length) {
      answer.top_adr_terms.forEach(t => {
        addText(`• ${t.meddra_term}: ${t.report_count} reports (${t.percentage}%)`, 10);
      });
    } else {
      addText("None reported", 10);
    }
    y += 3;

    addText("4. CAUSALITY & DECHALLENGE", 12, true);
    addText(`• Causality: ${answer.causality_statement || 'N/A'}`, 10);
    addText(`• Dechallenge/Rechallenge: ${answer.dechallenge_signal || 'N/A'}`, 10);
    y += 3;

    addText("5. REGULATORY RECOMMENDATION", 12, true);
    addText(`• Action Required: ${ACTION_CONFIG[answer.recommended_action]?.label || 'Routine Monitoring'}`, 10);
    addText(`• Confidence Level: ${answer.confidence_level?.toUpperCase() || 'LOW'}`, 10);
    if (triageOutput) {
      addText(`• Triage Urgency: ${triageOutput.urgency_level?.toUpperCase() || 'NORMAL'}`, 10);
    }
    y += 5;

    addText("-- Generated by PharmacoRAG --", 9, true);

    doc.save(`PvPI_Report_${result.intent?.drugs?.[0] || 'Drug'}.pdf`);
  };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>

      {/* ── Safety Critical Alert ── */}
      {isSafetyCritical && triageOutput && (
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className={`safety-alert ${triageOutput.urgency_level === 'critical' ? 'safety-alert-critical' : 'safety-alert-urgent'}`}
          style={{ marginBottom: '20px' }}
        >
          <div style={{
            width: 40, height: 40, borderRadius: 'var(--radius-full)',
            background: triageOutput.urgency_level === 'critical' ? '#FEE2E2' : '#FEF3C7',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
          }}>
            <AlertTriangle size={20} color={triageOutput.urgency_level === 'critical' ? 'var(--color-error)' : 'var(--color-warning)'} />
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1rem', color: triageOutput.urgency_level === 'critical' ? '#B91C1C' : '#92400E' }}>
              Safety Signal Detected — Urgency: {triageOutput.urgency_level?.toUpperCase()}
            </div>
            {triageOutput.trigger_reasons?.length > 0 && (
              <div style={{ fontSize: '0.875rem', marginTop: '4px', color: 'var(--color-text-secondary)' }}>
                {triageOutput.trigger_reasons.join(' · ')}
              </div>
            )}
            {triageOutput.recommended_escalation && (
              <div style={{ fontSize: '0.8125rem', marginTop: '6px', fontWeight: 500, color: triageOutput.urgency_level === 'critical' ? '#7F1D1D' : '#78350F' }}>
                Action: {triageOutput.recommended_escalation}
              </div>
            )}
            {triageOutput.cdsco_alert_exists && (
              <span className="badge badge-error" style={{ marginTop: '8px', display: 'inline-flex' }}>
                <Shield size={10} /> CDSCO Alert Exists
              </span>
            )}
          </div>
        </motion.div>
      )}

      {/* ── Summary Card ── */}
      <div className="card card-teal-border card-body" style={{ marginBottom: '20px' }}>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="flex items-center justify-between flex-wrap" style={{ marginBottom: '10px' }}>
              <div className="flex items-center gap-2 flex-wrap">
                {result.intent?.drugs?.map((d) => (
                  <span key={d} className="badge badge-primary" style={{ textTransform: 'capitalize', fontSize: '0.8125rem' }}>{d}</span>
                ))}
                {result.intent?.query_type && (
                  <span className="badge badge-gray">{result.intent.query_type.replace(/_/g, ' ')}</span>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button 
                  onClick={handleTranslate}
                  className="btn btn-outline" 
                  style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '6px' }}
                  disabled={isTranslating}
                >
                  <Languages size={14} /> {isTranslating ? 'Translating...' : (showHindi ? 'Show English' : 'Translate (हिंदी)')}
                </button>
                <button 
                  onClick={handleExportPvPI}
                  className="btn btn-outline" 
                  style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Download size={14} /> Export PvPI Report
                </button>
              </div>
            </div>
            <p style={{ fontSize: '1rem', lineHeight: 1.7, color: 'var(--color-text)' }}>
              {showHindi ? translatedSummary : answer.summary}
            </p>
          </div>
          <div style={{ flexShrink: 0 }}>
            <div className={`badge ${actionConfig.class}`} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 12px', fontSize: '0.8rem' }}>
              <ActionIcon size={12} />
              {actionConfig.label}
            </div>
            <div style={{ marginTop: '8px', textAlign: 'right' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Confidence</div>
              <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, color: confidenceColor, fontSize: '1rem' }}>
                {answer.confidence_level?.toUpperCase()}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Stat Cards ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <StatCard
          label="Total ADR Reports"
          value={(answer.total_reports_found || 0).toLocaleString()}
          icon={Database}
          color="var(--color-primary)"
        />
        <StatCard
          label="Data Sources"
          value={meta.collectionsSearched?.length || 4}
          icon={BookOpen}
          color="var(--color-info)"
          sub="FAERS · CDSCO · WHO · Labels"
        />
        <StatCard
          label="Fatal Reports"
          value={`${answer.severity_distribution?.fatal || 0}%`}
          icon={AlertTriangle}
          color={answer.severity_distribution?.fatal > 5 ? 'var(--color-error)' : 'var(--color-text-secondary)'}
        />
        {processingTime && (
          <StatCard
            label="Processing Time"
            value={processingTime < 1000 ? `${processingTime}ms` : `${(processingTime / 1000).toFixed(1)}s`}
            icon={Clock}
            color="var(--color-text-muted)"
          />
        )}
      </div>

      {/* ── Severity Distribution ── */}
      {answer.severity_distribution && (
        <div className="card card-body" style={{ marginBottom: '16px' }}>
          <SectionHeader icon={Activity} title="Severity Distribution" />
          <SeverityChart distribution={answer.severity_distribution} />
        </div>
      )}

      {/* ── Frequency Trend ── */}
      {answer.frequency_trend && (
        <div className="card card-body" style={{ marginBottom: '16px' }}>
          <SectionHeader icon={TrendingUp} title="Frequency Trend" />
          <TrendChart trend={answer.frequency_trend} />
        </div>
      )}

      {/* ── ADR Terms Table ── */}
      {answer.top_adr_terms?.length > 0 && (
        <div className="card card-body" style={{ marginBottom: '16px' }}>
          <SectionHeader icon={List} title="Top MedDRA Adverse Reaction Terms" count={answer.top_adr_terms.length} />
          <ADRTable terms={answer.top_adr_terms} />
        </div>
      )}

      {/* ── Follow-up Q&A ── */}
      <FollowUpChat drugs={result.intent?.drugs} summary={answer.summary} />

      {/* ── Similar Cases ── */}
      {answer.similar_cases?.length > 0 && (
        <div className="card card-body" style={{ marginBottom: '16px' }}>
          <SectionHeader icon={Activity} title="Similar Cases" />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '12px' }}>
            {answer.similar_cases.map((sc, i) => (
              <div key={i} style={{ padding: '12px', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-md)', borderLeft: '3px solid var(--color-warning)' }}>
                <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{sc.drug}</div>
                <div style={{ color: 'var(--color-error)', fontSize: '0.8125rem', marginTop: '2px' }}>{sc.adr}</div>
                <div style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem', marginTop: '4px', lineHeight: 1.5 }}>{sc.similarity_reason}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Causality & Dechallenge ── */}
      {(answer.causality_statement || answer.dechallenge_signal) && (
        <div className="card card-body" style={{ marginBottom: '16px' }}>
          <SectionHeader icon={Shield} title="Causality Assessment" />
          {answer.causality_statement && (
            <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)', lineHeight: 1.7, marginBottom: '8px' }}>
              {answer.causality_statement}
            </p>
          )}
          {answer.dechallenge_signal && (
            <div style={{ padding: '10px 14px', background: 'var(--color-primary-light)', borderRadius: 'var(--radius-md)', fontSize: '0.875rem', color: 'var(--color-primary-dark)' }}>
              <strong>Dechallenge Signal:</strong> {answer.dechallenge_signal}
            </div>
          )}
        </div>
      )}

      {/* ── Special Populations & Knowledge Gaps ── */}
      {(answer.special_population_flags?.length > 0 || answer.knowledge_gaps?.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
          {answer.special_population_flags?.length > 0 && (
            <div className="card card-body card-warning-border">
              <h4 style={{ fontFamily: 'var(--font-display)', fontSize: '0.9375rem', marginBottom: '10px' }}>Special Population Flags</h4>
              {answer.special_population_flags.map((flag, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', fontSize: '0.8125rem', marginBottom: '6px' }}>
                  <AlertTriangle size={12} color="var(--color-warning)" style={{ marginTop: 2, flexShrink: 0 }} />
                  {flag}
                </div>
              ))}
            </div>
          )}
          {answer.knowledge_gaps?.length > 0 && (
            <div className="card card-body" style={{ borderLeft: '4px solid var(--color-border)' }}>
              <h4 style={{ fontFamily: 'var(--font-display)', fontSize: '0.9375rem', marginBottom: '10px' }}>Knowledge Gaps</h4>
              {answer.knowledge_gaps.map((gap, i) => (
                <div key={i} style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', marginBottom: '4px' }}>
                  • {gap}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Evidence Cards ── */}
      {evidence.length > 0 && (
        <div className="card card-body" style={{ marginBottom: '16px' }}>
          <SectionHeader icon={Database} title="Retrieved Evidence" count={evidence.length} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {visibleEvidence.map((chunk, i) => (
              <EvidenceCard
                key={chunk.id || i}
                chunk={chunk}
                citationNumber={citations.find((c) => c.source_id === chunk.id || c.excerpt?.includes(chunk.text?.slice(0, 30)))?.id}
              />
            ))}
          </div>
          {evidence.length > 4 && (
            <button
              onClick={() => setShowAllEvidence(!showAllEvidence)}
              style={{ marginTop: '12px', background: 'none', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '8px 16px', cursor: 'pointer', fontSize: '0.875rem', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', width: '100%', justifyContent: 'center' }}
            >
              {showAllEvidence ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {showAllEvidence ? 'Show less' : `Show ${evidence.length - 4} more evidence chunks`}
            </button>
          )}
        </div>
      )}

      {/* ── Citations ── */}
      {citations.length > 0 && (
        <div className="card card-body" style={{ marginBottom: '16px' }}>
          <SectionHeader icon={BookOpen} title="Source Citations" count={citations.length} />
          <SourceCitation citations={citations} sourceQuality={citationMeta?.sourceQuality} />
        </div>
      )}

      {/* ── Evidence Quality ── */}
      {answer.evidence_quality && (
        <div style={{ padding: '12px 16px', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-md)', fontSize: '0.8125rem', color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
          <strong>Evidence Quality:</strong> {answer.evidence_quality}
        </div>
      )}

      {/* ── Auto Escalation Notification ── */}
      <AutoEscalationToast 
        urgency={triageOutput?.urgency_level} 
        drug={result.intent?.drugs?.[0] || 'Unknown Drug'} 
      />
    </motion.div>
  );
}

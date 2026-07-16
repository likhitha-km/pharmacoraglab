import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Database, Shield, Globe, FileText, Activity, RefreshCw, AlertTriangle, Clock, CheckCircle, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getHealth, getIngestStatus, triggerIngest } from '../utils/api';

const SOURCE_ICONS = { faers_reports: Database, cdsco_alerts: Shield, who_vigibase: Globe, drug_labels: FileText };
const SOURCE_COLORS = { faers_reports: 'var(--color-faers)', cdsco_alerts: 'var(--color-cdsco)', who_vigibase: 'var(--color-who)', drug_labels: 'var(--color-label)' };
const SOURCE_LABELS = { faers_reports: 'FDA FAERS', cdsco_alerts: 'CDSCO India', who_vigibase: 'WHO VigiAccess', drug_labels: 'Drug Labels' };

const DEMO_QUERIES = [
  'Show reported liver toxicity of Metformin',
  'Fatal outcomes for Paracetamol overdose',
  'Ciprofloxacin tendon rupture reports India',
  'CDSCO safety alerts fixed dose combinations',
  'Azithromycin cardiac QT prolongation',
];

function CollectionCard({ name, count }) {
  const Icon = SOURCE_ICONS[name] || Database;
  const color = SOURCE_COLORS[name] || 'var(--color-primary)';
  const label = SOURCE_LABELS[name] || name;

  return (
    <div className="card card-body" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
      <div style={{ width: 44, height: 44, borderRadius: 'var(--radius-md)', background: `${color}1A`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon size={20} color={color} />
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{label}</div>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '1.25rem', fontWeight: 700, color, lineHeight: 1.2 }}>
          {(count || 0).toLocaleString()}
        </div>
        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>documents indexed</div>
      </div>
      <div style={{ width: 8, height: 8, borderRadius: '50%', background: count > 0 ? 'var(--color-success)' : 'var(--color-error)' }} />
    </div>
  );
}

export default function Dashboard() {
  const [health, setHealth] = useState(null);
  const [ingestStatus, setIngestStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [ingestTriggered, setIngestTriggered] = useState(false);
  const navigate = useNavigate();

  const fetchData = async () => {
    setLoading(true);
    try {
      const [h, s] = await Promise.allSettled([getHealth(), getIngestStatus()]);
      if (h.status === 'fulfilled') setHealth(h.value);
      if (s.status === 'fulfilled') setIngestStatus(s.value);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const handleIngest = async () => {
    setIngestTriggered(true);
    try {
      await triggerIngest();
      setTimeout(fetchData, 3000);
    } catch (err) {
      console.error('Ingest trigger failed:', err);
    }
  };

  const collections = health?.collections || {};
  const totalDocs = health?.totalDocuments || 0;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-bg)', padding: '32px 0' }}>
      <div className="container">
        {/* Header */}
        <div className="flex items-center justify-between" style={{ marginBottom: '32px' }}>
          <div>
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.75rem', marginBottom: '4px' }}>Intelligence Dashboard</h1>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>System health, collection status, and quick access for regulators</p>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={fetchData}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        {/* System Status */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '32px' }}>
          {[
            { label: 'ChromaDB', value: health?.chroma === 'connected' ? 'Connected' : 'Disconnected', icon: Database, ok: health?.chroma === 'connected' },
            { label: 'Groq API', value: health?.groq === 'configured' ? 'Configured' : 'Missing Key', icon: Activity, ok: health?.groq === 'configured' },
            { label: 'Total Documents', value: totalDocs.toLocaleString(), icon: FileText, ok: totalDocs > 0 },
            { label: 'Collections Active', value: Object.keys(collections).filter((k) => collections[k] > 0).length + ' / 4', icon: Shield, ok: true },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <motion.div key={stat.label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="card card-body" style={{ borderLeft: `4px solid ${stat.ok ? 'var(--color-success)' : 'var(--color-error)'}` }}>
                <div className="flex items-center gap-2" style={{ marginBottom: '8px' }}>
                  <Icon size={14} color={stat.ok ? 'var(--color-success)' : 'var(--color-error)'} />
                  <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 500 }}>{stat.label}</span>
                </div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.125rem', fontWeight: 700, color: stat.ok ? 'var(--color-text)' : 'var(--color-error)' }}>
                  {loading ? '...' : stat.value}
                </div>
              </motion.div>
            );
          })}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
          {/* Collection Health */}
          <div>
            <h3 style={{ fontFamily: 'var(--font-display)', marginBottom: '16px', fontSize: '1.125rem' }}>Collection Health</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
              {Object.keys(SOURCE_LABELS).map((name) => (
                <CollectionCard key={name} name={name} count={collections[name] || 0} />
              ))}
            </div>

            {/* Index Rebuild */}
            <div className="card card-body" style={{ borderTop: '4px solid var(--color-primary)' }}>
              <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '8px', fontSize: '1rem' }}>Index Management</h4>
              <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', marginBottom: '12px', lineHeight: 1.6 }}>
                Rebuild the full pharmacovigilance index from FAERS, CDSCO, WHO, and DailyMed sources.
                Takes 3-10 minutes.
              </p>
              <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', marginBottom: '12px' }}>
                Last run: {ingestStatus?.lastRun ? new Date(ingestStatus.lastRun).toLocaleString() : 'Never'}
              </div>
              <button
                className="btn btn-primary"
                onClick={handleIngest}
                disabled={ingestTriggered || ingestStatus?.ingestionRunning}
              >
                <RefreshCw size={14} style={ingestStatus?.ingestionRunning ? { animation: 'spin 0.8s linear infinite' } : undefined} />
                {ingestStatus?.ingestionRunning ? 'Rebuilding...' : ingestTriggered ? 'Rebuild Triggered' : 'Rebuild Index'}
              </button>
              {ingestTriggered && (
                <p style={{ fontSize: '0.8rem', color: 'var(--color-success)', marginTop: '8px' }}>
                  Index rebuild started. Refresh in a few minutes.
                </p>
              )}
            </div>
          </div>

          {/* Quick Access */}
          <div>
            <h3 style={{ fontFamily: 'var(--font-display)', marginBottom: '16px', fontSize: '1.125rem' }}>Quick Query Access</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '24px' }}>
              {DEMO_QUERIES.map((q) => (
                <button
                  key={q}
                  onClick={() => navigate(`/query?q=${encodeURIComponent(q)}`)}
                  style={{ padding: '12px 16px', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', cursor: 'pointer', textAlign: 'left', fontSize: '0.875rem', color: 'var(--color-text)', transition: 'all 0.15s', display: 'flex', alignItems: 'center', gap: '10px' }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--color-primary)'; e.currentTarget.style.color = 'var(--color-primary)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)'; e.currentTarget.style.color = 'var(--color-text)'; }}
                >
                  <Search size={13} color="var(--color-text-muted)" style={{ flexShrink: 0 }} />
                  {q}
                </button>
              ))}
            </div>

            {/* Model Info */}
            <div className="card card-body" style={{ background: 'var(--color-surface-2)' }}>
              <h4 style={{ fontFamily: 'var(--font-display)', fontSize: '0.9375rem', marginBottom: '12px' }}>AI Models</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div className="flex justify-between">
                  <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>Fast Agents (Query/Citation/Triage)</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-primary)' }}>llama-3.1-8b</span>
                </div>
                <div className="flex justify-between">
                  <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>Smart Agent (Synthesis)</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-primary)' }}>llama-3.3-70b</span>
                </div>
                <div className="flex justify-between">
                  <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>Embeddings</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-success)' }}>local (Xenova)</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

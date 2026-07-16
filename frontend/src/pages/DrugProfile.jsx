import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Loader, GitCompare, Plus, X, BarChart2, Clock, Database, List, Shield } from 'lucide-react';
import { getDrugProfile, compareDrugs } from '../utils/api';
import ResultPanel from '../components/ResultPanel';
import SeverityChart from '../components/SeverityChart';
import TrendChart from '../components/TrendChart';
import EvidenceCard from '../components/EvidenceCard';
import DrugCompare from '../components/DrugCompare';
import AgentTrace from '../components/AgentTrace';
import AvailableDrugsModal from '../components/AvailableDrugsModal';
import FollowUpChat from '../components/FollowUpChat';

const TABS = ['Overview', 'ADR Analysis', 'Safety History', 'Compare', 'Raw Data'];

const CDSCO_DRUGS = {
  Ciprofloxacin: ['2022-03-28: Tendinitis/tendon rupture warning added', '2020-01-10: Peripheral neuropathy risk emphasized'],
  Paracetamol: ['2021-11-30: Public advisory on overdose hepatotoxicity', '2019-05-12: Skin reaction warnings updated'],
  Metformin: ['2021-06-15: Lactic acidosis label update'],
  Amoxicillin: ['2022-07-18: Hypersensitivity reaction safety signal'],
  Atorvastatin: ['2023-05-22: Myopathy/rhabdomyolysis enhanced warning'],
  Azithromycin: ['2023-02-14: QT prolongation cardiac safety alert'],
  Omeprazole: ['2023-08-10: Long-term PPI adverse effects advisory'],
  Metoprolol: ['2021-03-17: Beta-blocker label update'],
  Amlodipine: ['2023-11-05: Gingival hyperplasia signal detected'],
  Aspirin: ['2020-01-15: Reye syndrome and GI bleeding label update'],
};

export default function DrugProfile() {
  const { name } = useParams();
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('Overview');
  const [compareInput, setCompareInput] = useState('');
  const [compareDrugsList, setCompareDrugsList] = useState([]);
  const [compareResult, setCompareResult] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setProfile(null);
    getDrugProfile(name)
      .then((data) => {
        setProfile(data);
        if (data.answer?.total_reports_found === 0) {
          setShowModal(true);
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [name]);

  const handleCompare = async () => {
    if (compareDrugsList.length === 0) return;
    setCompareLoading(true);
    try {
      const result = await compareDrugs([name, ...compareDrugsList]);
      setCompareResult(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setCompareLoading(false);
    }
  };

  const answer = profile?.answer;
  const cdscoDates = CDSCO_DRUGS[name] || [];

  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-bg)' }}>
      {/* Header */}
      <div style={{ background: 'var(--color-surface)', borderBottom: '1px solid var(--color-border)', padding: '32px 0 24px' }}>
        <div className="container">
          {loading ? (
            <div className="flex items-center gap-3">
              <Loader size={20} style={{ animation: 'spin 0.8s linear infinite', color: 'var(--color-primary)' }} />
              <span style={{ color: 'var(--color-text-secondary)' }}>Loading drug safety profile for {name}...</span>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', fontWeight: 700, color: 'var(--color-primary)' }}>
                  {name}
                </h1>
                {profile?.isSafetyCritical && (
                  <span className="badge badge-error"><Shield size={11} /> Safety Signal</span>
                )}
                {profile?.intent?.query_type && (
                  <span className="badge badge-gray">{profile.intent.query_type.replace(/_/g, ' ')}</span>
                )}
              </div>
              {answer?.summary && (
                <p style={{ marginTop: '8px', color: 'var(--color-text-secondary)', maxWidth: '720px', fontSize: '0.9375rem', lineHeight: 1.6 }}>
                  {answer.summary.slice(0, 200)}...
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="container" style={{ padding: '24px var(--space-6)' }}>
        {error && (
          <div style={{ padding: '16px', background: 'var(--color-error-light)', border: '1px solid var(--color-error)', borderRadius: 'var(--radius-md)', marginBottom: '16px', color: '#B91C1C' }}>
            {error}
          </div>
        )}

        {!loading && profile && (
          <>
            {/* Tabs */}
            <div className="tabs" style={{ marginBottom: '24px', maxWidth: '600px' }}>
              {TABS.map((tab) => (
                <button key={tab} className={`tab-btn ${activeTab === tab ? 'active' : ''}`} onClick={() => setActiveTab(tab)}>
                  {tab}
                </button>
              ))}
            </div>

            {/* Overview */}
            {activeTab === 'Overview' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '20px' }}>
                  <div className="card card-body card-teal-border">
                    <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '12px' }}>Safety Summary</h4>
                    <p style={{ fontSize: '0.9rem', lineHeight: 1.7, color: 'var(--color-text-secondary)' }}>{answer?.summary}</p>
                    <div style={{ marginTop: '16px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <span className={`badge ${answer?.recommended_action?.includes('urgent') || answer?.recommended_action?.includes('regulatory') ? 'badge-error' : answer?.recommended_action?.includes('enhanced') || answer?.recommended_action?.includes('signal') ? 'badge-warning' : 'badge-success'}`}>
                        {answer?.recommended_action?.replace(/_/g, ' ')}
                      </span>
                      <span className={`badge ${answer?.confidence_level === 'high' ? 'badge-success' : answer?.confidence_level === 'moderate' ? 'badge-warning' : 'badge-gray'}`}>
                        {answer?.confidence_level} confidence
                      </span>
                    </div>
                  </div>
                  <div className="card card-body">
                    <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '12px' }}>Severity Distribution</h4>
                    {answer?.severity_distribution && <SeverityChart distribution={answer.severity_distribution} />}
                  </div>
                </div>

                {/* Follow-up Chat */}
                <div style={{ marginBottom: '20px' }}>
                  <FollowUpChat drugs={[name]} summary={answer?.summary} />
                </div>

                {/* Top 5 ADRs */}
                {answer?.top_adr_terms?.slice(0, 5).length > 0 && (
                  <div className="card card-body">
                    <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '16px' }}>Top Adverse Reactions</h4>
                    {answer.top_adr_terms.slice(0, 5).map((term, i) => (
                      <div key={i} style={{ marginBottom: '12px' }}>
                        <div className="flex justify-between" style={{ marginBottom: '4px' }}>
                          <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>{term.meddra_term}</span>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--color-primary)' }}>
                            {term.percentage?.toFixed(1)}%
                          </span>
                        </div>
                        <div className="progress-bar">
                          <div className="progress-fill" style={{ width: `${term.percentage || 0}%`, background: 'var(--color-primary)' }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {/* ADR Analysis */}
            {activeTab === 'ADR Analysis' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <ResultPanel result={profile} />
              </motion.div>
            )}

            {/* Safety History */}
            {activeTab === 'Safety History' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="card card-body">
                  <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '16px' }}>CDSCO Regulatory History for {name}</h4>
                  {cdscoDates.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {cdscoDates.map((entry, i) => (
                        <div key={i} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '12px', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-md)', borderLeft: '3px solid var(--color-primary)' }}>
                          <Shield size={16} color="var(--color-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span style={{ fontSize: '0.875rem', lineHeight: 1.6 }}>{entry}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>No CDSCO regulatory history found for this drug.</p>
                  )}

                  {answer?.frequency_trend && (
                    <div style={{ marginTop: '24px' }}>
                      <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '16px' }}>Adverse Event Frequency Trend</h4>
                      <TrendChart trend={answer.frequency_trend} />
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* Compare */}
            {activeTab === 'Compare' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="card card-body" style={{ marginBottom: '20px' }}>
                  <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '16px' }}>Add Drugs to Compare with {name}</h4>
                  <div className="flex gap-2">
                    <input
                      className="input"
                      placeholder="e.g. Ciprofloxacin"
                      value={compareInput}
                      onChange={(e) => setCompareInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && compareInput.trim() && compareDrugsList.length < 2) {
                          setCompareDrugsList([...compareDrugsList, compareInput.trim()]);
                          setCompareInput('');
                        }
                      }}
                      style={{ flex: 1 }}
                    />
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => { if (compareInput.trim() && compareDrugsList.length < 2) { setCompareDrugsList([...compareDrugsList, compareInput.trim()]); setCompareInput(''); } }}
                    >
                      <Plus size={14} /> Add
                    </button>
                  </div>
                  <div className="flex gap-2 mt-4 flex-wrap">
                    <span className="badge badge-primary">{name} (base)</span>
                    {compareDrugsList.map((d) => (
                      <button key={d} onClick={() => setCompareDrugsList(compareDrugsList.filter((x) => x !== d))} style={{ background: 'none', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-full)', padding: '3px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8125rem' }}>
                        {d} <X size={11} />
                      </button>
                    ))}
                  </div>
                  <button
                    className="btn btn-primary mt-4"
                    onClick={handleCompare}
                    disabled={compareDrugsList.length === 0 || compareLoading}
                  >
                    {compareLoading ? <Loader size={14} style={{ animation: 'spin 0.8s linear infinite' }} /> : <GitCompare size={14} />}
                    {compareLoading ? 'Comparing...' : 'Compare Drugs'}
                  </button>
                </div>
                {compareResult && (
                  <DrugCompare profiles={compareResult.comparison} />
                )}
              </motion.div>
            )}

            {/* Raw Data */}
            {activeTab === 'Raw Data' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="card card-body">
                  <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '16px' }}>Raw JSON Response</h4>
                  <pre style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', overflowX: 'auto', background: 'var(--color-surface-2)', padding: '16px', borderRadius: 'var(--radius-md)', lineHeight: 1.6, maxHeight: '600px', overflowY: 'auto', color: 'var(--color-text)' }}>
                    {JSON.stringify(profile, null, 2)}
                  </pre>
                </div>
              </motion.div>
            )}
          </>
        )}

        {/* Loading skeleton */}
        {loading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="flex items-center gap-3">
              <Loader size={16} style={{ animation: 'spin 0.8s linear infinite', color: 'var(--color-primary)' }} />
              <span style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>Running multi-agent analysis...</span>
            </div>
            <AgentTrace agents={[]} isLoading={true} />
          </div>
        )}
      </div>

      {/* Missing Drug Modal */}
      <AvailableDrugsModal 
        isOpen={showModal} 
        onClose={() => setShowModal(false)} 
        queryDrug={name} 
      />
    </div>
  );
}

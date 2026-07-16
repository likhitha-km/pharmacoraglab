import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Filter, RefreshCw, Database, Shield, Globe, FileText, ChevronDown, ChevronUp } from 'lucide-react';
import SearchBar from '../components/SearchBar';
import AgentTrace from '../components/AgentTrace';
import ResultPanel from '../components/ResultPanel';
import AvailableDrugsModal from '../components/AvailableDrugsModal';
import { postQuery } from '../utils/api';

const COLLECTION_OPTIONS = [
  { id: 'faers_reports', label: 'FDA FAERS', icon: Database, color: 'var(--color-faers)' },
  { id: 'cdsco_alerts', label: 'CDSCO Alerts', icon: Shield, color: 'var(--color-cdsco)' },
  { id: 'drug_labels', label: 'Drug Labels', icon: FileText, color: 'var(--color-label)' },
  { id: 'who_vigibase', label: 'WHO VigiBase', icon: Globe, color: 'var(--color-who)' },
];

export default function Query() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialQuery = searchParams.get('q') || '';

  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState(null);
  const [agentTrace, setAgentTrace] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedCollections, setSelectedCollections] = useState(COLLECTION_OPTIONS.map((c) => c.id));
  const [showFilters, setShowFilters] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const hasRunInitial = useRef(false);

  const runQuery = async (q) => {
    if (!q?.trim()) return;
    setIsLoading(true);
    setError(null);
    setResult(null);
    setAgentTrace([]);

    try {
      const data = await postQuery(q.trim(), { collections: selectedCollections });
      setResult(data);
      setAgentTrace(data.agentTrace || []);
      if (data.answer?.total_reports_found === 0) {
        setShowModal(true);
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Query failed. Please try again.');
      // If error occurs, we could also show modal, but let's stick to 0 reports for now
    } finally {
      setIsLoading(false);
    }
  };

  // Run query on mount if URL has query param
  useEffect(() => {
    if (initialQuery && !hasRunInitial.current) {
      hasRunInitial.current = true;
      setQuery(initialQuery);
      runQuery(initialQuery);
    }
  }, [initialQuery]);

  const handleSearch = (q) => {
    setQuery(q);
    navigate(`/query?q=${encodeURIComponent(q)}`, { replace: true });
    runQuery(q);
  };

  const toggleCollection = (id) => {
    setSelectedCollections((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-bg)' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '340px 1fr', minHeight: '100vh', gap: 0 }}>

        {/* ── Left Panel ── */}
        <div style={{ borderRight: '1px solid var(--color-border)', background: 'var(--color-surface)', padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px', position: 'sticky', top: 64, height: 'calc(100vh - 64px)', overflowY: 'auto' }}>
          <div>
            <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1rem', marginBottom: '12px', color: 'var(--color-text)' }}>
              Search Query
            </h3>
            <SearchBar initialValue={query} onSearch={handleSearch} compact />
          </div>

          {/* Collection Filters */}
          <div>
            <button
              onClick={() => setShowFilters(!showFilters)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontFamily: 'var(--font-display)', fontSize: '0.9375rem', fontWeight: 600, color: 'var(--color-text)', width: '100%', padding: 0 }}
            >
              <Filter size={15} />
              Data Sources
              {showFilters ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            <AnimatePresence>
              {showFilters && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  style={{ overflow: 'hidden', marginTop: '12px' }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {COLLECTION_OPTIONS.map((col) => {
                      const Icon = col.icon;
                      const checked = selectedCollections.includes(col.id);
                      return (
                        <label
                          key={col.id}
                          style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', padding: '8px 10px', borderRadius: 'var(--radius-md)', background: checked ? 'var(--color-surface-2)' : 'transparent', transition: 'background 0.15s' }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCollection(col.id)}
                            style={{ accentColor: col.color, width: 16, height: 16 }}
                          />
                          <Icon size={14} color={col.color} />
                          <span style={{ fontSize: '0.875rem', fontWeight: 500, color: checked ? 'var(--color-text)' : 'var(--color-text-muted)' }}>
                            {col.label}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Re-run button */}
          <button
            id="rerun-query-btn"
            className="btn btn-primary"
            onClick={() => runQuery(query)}
            disabled={isLoading || !query}
            style={{ width: '100%' }}
          >
            <RefreshCw size={15} style={isLoading ? { animation: 'spin 0.8s linear infinite' } : undefined} />
            {isLoading ? 'Processing...' : 'Re-run Query'}
          </button>

          {/* Agent trace in sidebar while loading */}
          {(isLoading || agentTrace.length > 0) && (
            <div style={{ flex: 1, minHeight: 0 }}>
              <div className="divider" />
              <AgentTrace
                agents={agentTrace}
                isLoading={isLoading}
                totalTime={result?.processingTime}
              />
            </div>
          )}
        </div>

        {/* ── Right Panel ── */}
        <div style={{ padding: '32px', overflowY: 'auto' }}>
          {/* Initial state */}
          {!query && !isLoading && !result && (
            <div style={{ textAlign: 'center', padding: '80px 20px', color: 'var(--color-text-muted)' }}>
              <Database size={48} style={{ margin: '0 auto 16px', opacity: 0.3 }} />
              <p style={{ fontSize: '1rem' }}>Enter a pharmacovigilance query to begin</p>
            </div>
          )}

          {/* Error state */}
          {error && !isLoading && (
            <div style={{ padding: '20px', background: 'var(--color-error-light)', border: '1px solid var(--color-error)', borderRadius: 'var(--radius-lg)', color: '#B91C1C', marginBottom: '16px' }}>
              {error}
            </div>
          )}

          {/* Loading state — show skeleton */}
          {isLoading && agentTrace.length === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {[200, 80, 120, 80].map((h, i) => (
                <div key={i} className="skeleton" style={{ height: h, width: '100%' }} />
              ))}
            </div>
          )}

          {result && !isLoading && <ResultPanel result={result} />}
        </div>
      </div>
      
      {/* Missing Drug Modal */}
      <AvailableDrugsModal 
        isOpen={showModal} 
        onClose={() => setShowModal(false)} 
        queryDrug={result?.intent?.drugs?.[0]} 
      />
    </div>
  );
}

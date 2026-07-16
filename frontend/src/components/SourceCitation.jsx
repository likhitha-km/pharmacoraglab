import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Database, Shield, Globe, FileText } from 'lucide-react';

const SOURCE_ICONS = {
  faers: Database,
  cdsco: Shield,
  who: Globe,
  label: FileText,
  fda_api: Database,
};

const SOURCE_LABELS = {
  faers: 'FDA FAERS',
  cdsco: 'CDSCO India',
  who: 'WHO VigiAccess',
  label: 'Drug Label',
  fda_api: 'FDA FAERS API',
};

function CitationItem({ citation }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = SOURCE_ICONS[citation.source_type] || Database;
  const sourceLabel = SOURCE_LABELS[citation.source_type] || citation.source_type;

  return (
    <div className="citation-item">
      <div className="citation-number">{citation.id}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Claim */}
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text)', marginBottom: '4px', lineHeight: 1.5 }}>
          {citation.claim}
        </p>

        {/* Source metadata */}
        <div className="flex items-center flex-wrap gap-3" style={{ marginTop: '4px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
            <Icon size={11} />
            <strong>{sourceLabel}</strong>
          </span>
          {citation.source_date && (
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              {citation.source_date}
            </span>
          )}
          {citation.source_id && citation.source_id !== 'N/A' && (
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>
              ID: {citation.source_id}
            </span>
          )}
        </div>

        {/* Expandable excerpt */}
        {citation.excerpt && (
          <button
            onClick={() => setExpanded(!expanded)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              color: 'var(--color-primary)',
              fontSize: '0.75rem',
              marginTop: '6px',
              padding: 0,
              fontWeight: 500,
            }}
          >
            {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            {expanded ? 'Hide excerpt' : 'Show excerpt'}
          </button>
        )}

        {expanded && citation.excerpt && (
          <div
            style={{
              marginTop: '8px',
              padding: '8px 12px',
              background: 'var(--color-surface-2)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.8125rem',
              fontStyle: 'italic',
              color: 'var(--color-text-secondary)',
              borderLeft: '3px solid var(--color-primary)',
            }}
          >
            {citation.excerpt}
          </div>
        )}

        {/* URL */}
        {citation.source_url && (
          <a
            href={citation.source_url}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              color: 'var(--color-primary)',
              fontSize: '0.75rem',
              marginTop: '6px',
              textDecoration: 'none',
            }}
          >
            <ExternalLink size={11} />
            View source
          </a>
        )}
      </div>
    </div>
  );
}

export default function SourceCitation({ citations = [], sourceQuality = '' }) {
  if (citations.length === 0) {
    return (
      <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
        No citations generated for this query.
      </p>
    );
  }

  return (
    <div>
      {/* Quality banner */}
      {sourceQuality && (
        <div
          style={{
            padding: '8px 14px',
            background: 'var(--color-primary-light)',
            borderRadius: 'var(--radius-md)',
            marginBottom: '16px',
            fontSize: '0.8125rem',
            color: 'var(--color-primary-dark)',
            fontStyle: 'italic',
          }}
        >
          {sourceQuality}
        </div>
      )}

      {/* Citations list */}
      <div>
        {citations.map((citation) => (
          <CitationItem key={citation.id} citation={citation} />
        ))}
      </div>
    </div>
  );
}

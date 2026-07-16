import React from 'react';
import { Database, Shield, Globe, FileText, ExternalLink } from 'lucide-react';

const SOURCE_CONFIG = {
  faers: {
    label: 'FDA FAERS',
    icon: Database,
    className: 'badge-faers',
    borderColor: 'var(--color-faers)',
    bgColor: 'var(--color-faers-light)',
  },
  cdsco: {
    label: 'CDSCO India',
    icon: Shield,
    className: 'badge-cdsco',
    borderColor: 'var(--color-cdsco)',
    bgColor: 'var(--color-cdsco-light)',
  },
  who: {
    label: 'WHO VigiAccess',
    icon: Globe,
    className: 'badge-who',
    borderColor: 'var(--color-who)',
    bgColor: 'var(--color-who-light)',
  },
  label: {
    label: 'Drug Label',
    icon: FileText,
    className: 'badge-label',
    borderColor: 'var(--color-label)',
    bgColor: 'var(--color-label-light)',
  },
  fda_api: {
    label: 'FDA FAERS',
    icon: Database,
    className: 'badge-faers',
    borderColor: 'var(--color-faers)',
    bgColor: 'var(--color-faers-light)',
  },
};

export default function EvidenceCard({ chunk, citationNumber }) {
  const sourceType = chunk.source_type || chunk.metadata?.source_type || 'faers';
  const config = SOURCE_CONFIG[sourceType] || SOURCE_CONFIG.faers;
  const Icon = config.icon;

  const drug = chunk.metadata?.drug || '';
  const date = chunk.metadata?.date || chunk.metadata?.year || '';
  const country = chunk.metadata?.country || '';
  const severity = chunk.metadata?.severity || '';
  const relevance = chunk.relevanceScore ? Math.round(chunk.relevanceScore * 100) : null;
  const sourceUrl = chunk.metadata?.source_url;

  return (
    <div
      className="evidence-card"
      style={{ borderLeft: `3px solid ${config.borderColor}` }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`badge ${config.className}`}>
            <Icon size={10} />
            {config.label}
          </span>
          {drug && (
            <span className="badge badge-gray" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>
              {drug}
            </span>
          )}
          {severity && (
            <span
              className={`badge ${
                severity === 'fatal' ? 'badge-error'
                  : severity === 'serious' ? 'badge-warning'
                  : severity === 'moderate' ? 'badge-warning'
                  : 'badge-success'
              }`}
              style={{ fontSize: '0.7rem' }}
            >
              {severity}
            </span>
          )}
        </div>

        {/* Citation number */}
        {citationNumber != null && (
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.7rem',
              fontWeight: 600,
              color: 'var(--color-primary)',
              background: 'var(--color-primary-light)',
              padding: '2px 8px',
              borderRadius: 'var(--radius-sm)',
              flexShrink: 0,
            }}
          >
            [{citationNumber}]
          </span>
        )}
      </div>

      {/* Excerpt */}
      <p className="evidence-card-excerpt">
        {chunk.text?.slice(0, 280)}{chunk.text?.length > 280 ? '...' : ''}
      </p>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2" style={{ marginTop: '8px' }}>
        <div className="flex items-center gap-3">
          {date && (
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)' }}>
              {date}
            </span>
          )}
          {country && (
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              {country}
            </span>
          )}
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: '3px', fontSize: '0.75rem' }}
            >
              <ExternalLink size={11} />
              Source
            </a>
          )}
        </div>
        {relevance != null && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <div
              style={{
                width: '40px',
                height: '4px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--color-border)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${relevance}%`,
                  height: '100%',
                  background: relevance >= 80 ? 'var(--color-success)'
                    : relevance >= 60 ? 'var(--color-primary)'
                    : 'var(--color-warning)',
                  borderRadius: 'var(--radius-full)',
                }}
              />
            </div>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>
              {relevance}%
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

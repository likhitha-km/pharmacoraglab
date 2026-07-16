import React from 'react';
import { AlertTriangle } from 'lucide-react';
import SeverityChart from './SeverityChart';

const METRIC_KEYS = [
  { key: 'total_reports_found', label: 'Total Reports', format: (v) => (v || 0).toLocaleString() },
  { key: ['answer', 'severity_distribution', 'serious'], label: 'Serious ADRs', format: (v, profile) => `${profile?.answer?.severity_distribution?.serious || 0}%` },
  { key: ['answer', 'severity_distribution', 'fatal'], label: 'Fatal Reports', format: (v, profile) => `${profile?.answer?.severity_distribution?.fatal || 0}%` },
  { key: ['answer', 'recommended_action'], label: 'Action', format: (v, profile) => profile?.answer?.recommended_action?.replace(/_/g, ' ') || 'N/A' },
];

function CompareMetricRow({ label, values, highlight }) {
  const maxIdx = values.indexOf(Math.max(...values.filter((v) => typeof v === 'number')));

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `120px repeat(${values.length}, 1fr)`,
        gap: '1px',
        borderBottom: '1px solid var(--color-border)',
      }}
    >
      <div style={{ padding: '10px 12px', fontSize: '0.8125rem', color: 'var(--color-text-secondary)', fontWeight: 500, background: 'var(--color-surface-2)' }}>
        {label}
      </div>
      {values.map((v, i) => (
        <div
          key={i}
          style={{
            padding: '10px 12px',
            fontSize: '0.875rem',
            fontFamily: typeof v === 'number' ? 'var(--font-mono)' : 'var(--font-body)',
            fontWeight: highlight && i === maxIdx ? 700 : 400,
            color: highlight && i === maxIdx ? 'var(--color-warning)' : 'var(--color-text)',
            background: highlight && i === maxIdx ? 'var(--color-warning-light)' : 'var(--color-surface)',
          }}
        >
          {typeof v === 'number' ? v.toLocaleString() : (v || '—')}
          {highlight && i === maxIdx && typeof v === 'number' && (
            <AlertTriangle size={12} style={{ marginLeft: 4, color: 'var(--color-warning)', verticalAlign: 'middle' }} />
          )}
        </div>
      ))}
    </div>
  );
}

export default function DrugCompare({ profiles = [] }) {
  if (!profiles || profiles.length < 2) {
    return (
      <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
        Select at least 2 drugs to compare
      </div>
    );
  }

  const drugs = profiles.map((p) => p.drug || p.query?.split(' ').pop() || 'Drug');
  const answers = profiles.map((p) => p.profile?.answer || p.answer);

  const totalReports = answers.map((a) => a?.total_reports_found || 0);
  const seriousPct = answers.map((a) => a?.severity_distribution?.serious || 0);
  const fatalPct = answers.map((a) => a?.severity_distribution?.fatal || 0);

  return (
    <div>
      {/* Drug headers */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `120px repeat(${drugs.length}, 1fr)`,
          gap: '1px',
          marginBottom: '2px',
        }}
      >
        <div style={{ padding: '12px', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-md) 0 0 0' }} />
        {drugs.map((drug, i) => (
          <div
            key={drug}
            style={{
              padding: '12px 16px',
              background: 'var(--color-primary)',
              color: 'white',
              fontFamily: 'var(--font-display)',
              fontSize: '1rem',
              fontWeight: 600,
              textAlign: 'center',
              borderRadius: i === drugs.length - 1 ? '0 var(--radius-md) 0 0' : 0,
            }}
          >
            {drug}
          </div>
        ))}
      </div>

      {/* Comparison rows */}
      <div style={{ border: '1px solid var(--color-border)', borderRadius: '0 0 var(--radius-md) var(--radius-md)', overflow: 'hidden' }}>
        <CompareMetricRow label="Total Reports" values={totalReports} highlight />
        <CompareMetricRow label="Serious ADRs %" values={seriousPct} highlight />
        <CompareMetricRow label="Fatal Reports %" values={fatalPct} highlight />
        <CompareMetricRow
          label="Action"
          values={answers.map((a) => a?.recommended_action?.replace(/_/g, ' ') || '—')}
          highlight={false}
        />
        <CompareMetricRow
          label="Confidence"
          values={answers.map((a) => a?.confidence_level || '—')}
          highlight={false}
        />
      </div>

      {/* Severity charts per drug */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${drugs.length}, 1fr)`,
          gap: '16px',
          marginTop: '24px',
        }}
      >
        {drugs.map((drug, i) => (
          <div key={drug} className="card card-body">
            <h4 style={{ fontFamily: 'var(--font-display)', fontSize: '0.9375rem', marginBottom: '12px', color: 'var(--color-primary)' }}>
              {drug} — Severity
            </h4>
            <SeverityChart distribution={answers[i]?.severity_distribution || {}} />
          </div>
        ))}
      </div>

      {/* Summaries */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${drugs.length}, 1fr)`,
          gap: '16px',
          marginTop: '16px',
        }}
      >
        {drugs.map((drug, i) => (
          <div key={drug} className="card card-body" style={{ background: 'var(--color-surface-2)' }}>
            <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
              <strong style={{ color: 'var(--color-text)' }}>{drug}:</strong>{' '}
              {answers[i]?.summary || 'No summary available.'}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

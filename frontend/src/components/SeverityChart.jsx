import React from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, Cell } from 'recharts';

const SEVERITY_CONFIG = {
  mild: { color: '#10B981', label: 'Mild' },
  moderate: { color: '#F59E0B', label: 'Moderate' },
  serious: { color: '#EF4444', label: 'Serious' },
  fatal: { color: '#7F1D1D', label: 'Fatal' },
};

const CustomTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const entry = payload[0];
  return (
    <div style={{
      background: 'var(--color-surface)',
      border: '1px solid var(--color-border)',
      borderRadius: 'var(--radius-md)',
      padding: '10px 14px',
      boxShadow: 'var(--shadow-lg)',
    }}>
      <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, marginBottom: '4px' }}>{entry.name}</div>
      <div style={{ fontFamily: 'var(--font-mono)', color: entry.fill, fontSize: '1.25rem', fontWeight: 700 }}>
        {entry.value.toFixed(1)}%
      </div>
    </div>
  );
};

export default function SeverityChart({ distribution = {} }) {
  const { mild = 0, moderate = 0, serious = 0, fatal = 0 } = distribution;

  const data = [
    { name: 'Mild', value: mild, color: SEVERITY_CONFIG.mild.color },
    { name: 'Moderate', value: moderate, color: SEVERITY_CONFIG.moderate.color },
    { name: 'Serious', value: serious, color: SEVERITY_CONFIG.serious.color },
    { name: 'Fatal', value: fatal, color: SEVERITY_CONFIG.fatal.color },
  ];

  const total = mild + moderate + serious + fatal;

  return (
    <div style={{ width: '100%' }}>
      {/* Stacked horizontal bar */}
      <div
        style={{
          display: 'flex',
          height: '32px',
          borderRadius: 'var(--radius-full)',
          overflow: 'hidden',
          width: '100%',
          marginBottom: '16px',
          boxShadow: 'var(--shadow-xs)',
        }}
      >
        {data.map((seg) => {
          const pct = total > 0 ? (seg.value / total) * 100 : 0;
          return pct > 0 ? (
            <div
              key={seg.name}
              title={`${seg.name}: ${seg.value.toFixed(1)}%`}
              style={{
                width: `${pct}%`,
                background: seg.color,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'white',
                fontSize: '0.7rem',
                fontWeight: 700,
                transition: 'width 0.6s ease',
                minWidth: pct > 5 ? 'auto' : '0',
              }}
            >
              {pct > 8 ? `${seg.value.toFixed(0)}%` : ''}
            </div>
          ) : null;
        })}
      </div>

      {/* Bar Chart */}
      <ResponsiveContainer width="100%" height={140}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, left: 60, bottom: 0 }}>
          <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fontFamily: 'var(--font-mono)' }} />
          <YAxis type="category" dataKey="name" tick={{ fontSize: 13, fontFamily: 'var(--font-body)', fontWeight: 500 }} width={55} />
          <Tooltip content={<CustomTooltip />} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={20}>
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 justify-center mt-2">
        {data.map((seg) => (
          <div key={seg.name} className="flex items-center gap-2" style={{ fontSize: '0.8125rem' }}>
            <div style={{ width: 10, height: 10, borderRadius: 2, background: seg.color, flexShrink: 0 }} />
            <span style={{ color: 'var(--color-text-secondary)' }}>
              {seg.name}: <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, color: seg.color }}>{seg.value.toFixed(1)}%</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

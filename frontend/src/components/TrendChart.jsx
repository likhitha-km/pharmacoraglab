import React from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

const DIRECTION_CONFIG = {
  rising: { icon: TrendingUp, color: 'var(--color-error)', bg: 'var(--color-error-light)', label: 'Rising' },
  falling: { icon: TrendingDown, color: 'var(--color-success)', bg: 'var(--color-success-light)', label: 'Falling' },
  stable: { icon: Minus, color: 'var(--color-info)', bg: 'var(--color-info-light)', label: 'Stable' },
};

// Generate synthetic trend data if none provided
function generateTrendData(direction, pctChange) {
  const base = 100;
  const years = ['2020', '2021', '2022', '2023', '2024'];
  return years.map((year, i) => {
    let value;
    if (direction === 'rising') {
      value = Math.round(base + (pctChange / 4) * i * base / 100 + (Math.random() - 0.5) * 10);
    } else if (direction === 'falling') {
      value = Math.round(base - (Math.abs(pctChange) / 4) * i * base / 100 + (Math.random() - 0.5) * 8);
    } else {
      value = Math.round(base + (Math.random() - 0.5) * 15);
    }
    return { year, reports: Math.max(0, value) };
  });
}

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{
      background: 'var(--color-surface)',
      border: '1px solid var(--color-border)',
      borderRadius: 'var(--radius-md)',
      padding: '8px 12px',
      boxShadow: 'var(--shadow-lg)',
    }}>
      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{label}</div>
      <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--color-primary)', fontSize: '1rem' }}>
        {payload[0]?.value} reports
      </div>
    </div>
  );
};

export default function TrendChart({ trend = {} }) {
  const { direction = 'stable', percentage_change = 0, period = 'Last 5 years', dataPoints } = trend;
  const config = DIRECTION_CONFIG[direction] || DIRECTION_CONFIG.stable;
  const Icon = config.icon;
  const chartData = dataPoints?.length > 0 ? dataPoints : generateTrendData(direction, percentage_change);

  return (
    <div style={{ width: '100%' }}>
      {/* Direction Badge */}
      <div className="flex items-center gap-3 mb-4">
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 12px',
            borderRadius: 'var(--radius-full)',
            background: config.bg,
            color: config.color,
            fontSize: '0.875rem',
            fontWeight: 600,
          }}
        >
          <Icon size={14} />
          {config.label}
        </div>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.875rem', color: config.color, fontWeight: 600 }}>
          {percentage_change > 0 ? '+' : ''}{percentage_change}%
        </span>
        <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>{period}</span>
      </div>

      {/* Line Chart */}
      <ResponsiveContainer width="100%" height={120}>
        <LineChart data={chartData} margin={{ top: 4, right: 10, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
          <XAxis dataKey="year" tick={{ fontSize: 11, fontFamily: 'var(--font-mono)' }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} hide />
          <Tooltip content={<CustomTooltip />} />
          <Line
            type="monotone"
            dataKey="reports"
            stroke="var(--color-primary)"
            strokeWidth={2.5}
            dot={{ fill: 'var(--color-primary)', r: 3, strokeWidth: 0 }}
            activeDot={{ r: 5, fill: 'var(--color-primary-dark)' }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

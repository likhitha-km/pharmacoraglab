import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { CheckCircle2, AlertTriangle, MinusCircle } from 'lucide-react';
import { prefersReducedMotion } from '../../hooks/motion.js';
import './charts.css';

/* Colour follows the series, never its rank. Slots are the validated categorical order
   (see charts.css); a series keeps its slot whatever filters remove. */
export const SLOT = (i) => `var(--series-${(i % 6) + 1})`;
const STATUS_FILL = { completed: 'var(--viz-good)', partial: 'var(--viz-warn)', failed: 'var(--viz-bad)', cancelled: 'var(--viz-neutral)', other: 'var(--viz-neutral)', inconclusive: 'var(--viz-neutral)' };
export const fillFor = (series, i, { status = false } = {}) => (status ? STATUS_FILL[series.key] : (series.key === 'other' || series.key === 'inconclusive' ? 'var(--viz-neutral)' : SLOT(i)));

const anim = () => !prefersReducedMotion();
export const periodLabel = (k, unit) => {
  const d = new Date(`${k}T00:00:00Z`);
  return unit === 'month' ? d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const nf = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));

export function Legend({ series, status }) {
  if (!series || series.length < 2) return null;
  return (
    <ul className="viz-legend" aria-label="Legend">
      {series.map((s, i) => <li key={s.key}><span className="viz-swatch" style={{ background: fillFor(s, i, { status }) }} />{s.label}</li>)}
    </ul>
  );
}

function TipBox({ active, payload, label, title }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => p.value != null);
  const total = rows.reduce((n, p) => n + (Number(p.value) || 0), 0);
  return (
    <div className="viz-tip" role="status">
      <div className="viz-tip-title">{title ? title(label, payload) : label}</div>
      {[...rows].reverse().map((p) => (
        <div key={p.dataKey} className="viz-tip-row"><span className="viz-swatch" style={{ background: p.color || p.fill || p.stroke }} /><span>{p.name}</span><b>{nf(p.value)}</b></div>
      ))}
      {rows.length > 2 && <div className="viz-tip-row viz-tip-total"><span /><span>Total</span><b>{nf(total)}</b></div>}
    </div>
  );
}

const axis = { fontSize: 11.5, fill: 'var(--text-3)' };

/** Stacked bars. `horizontal` puts categories down the side (people, priorities). */
export function StackedBars({ data, series, horizontal = false, unit, status = false, height, labelWidth = 150 }) {
  const shown = series.filter((s) => data.some((d) => d[s.key] > 0));
  const use = shown.length ? shown : series;
  const idx = (s) => series.findIndex((x) => x.key === s.key);
  const h = height || (horizontal ? Math.max(120, data.length * 34 + 40) : 240);
  const last = use[use.length - 1]?.key;
  return (
    <>
      <Legend series={use} status={status} />
      <div style={{ height: h }}>
        <ResponsiveContainer>
          <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 6, right: 12, bottom: 0, left: horizontal ? 0 : -18 }} barCategoryGap="28%">
            <CartesianGrid stroke="var(--viz-grid)" horizontal={!horizontal} vertical={horizontal} />
            {horizontal ? (
              <>
                <XAxis type="number" allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="label" width={labelWidth} tick={{ ...axis, fill: 'var(--text-2)' }} axisLine={{ stroke: 'var(--viz-axis)' }} tickLine={false} />
              </>
            ) : (
              <>
                <XAxis dataKey="period" tickFormatter={(k) => periodLabel(k, unit)} tick={axis} axisLine={{ stroke: 'var(--viz-axis)' }} tickLine={false} minTickGap={12} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
              </>
            )}
            <Tooltip cursor={{ fill: 'var(--viz-hover)' }} content={<TipBox title={horizontal ? undefined : (k) => (unit === 'month' ? periodLabel(k, unit) : `Week of ${periodLabel(k, unit)}`)} />} />
            {use.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} stackId="s" fill={fillFor(s, idx(s), { status })} stroke="var(--viz-surface)" strokeWidth={2} maxBarSize={24}
                radius={s.key === last ? (horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]) : 0} isAnimationActive={anim()} animationDuration={700} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** Lines over time with a crosshair tooltip. */
export function TrendLines({ data, series, unit, height = 240 }) {
  return (
    <>
      <Legend series={series} />
      <div style={{ height }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 14, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
            <XAxis dataKey="period" tickFormatter={(k) => periodLabel(k, unit)} tick={axis} axisLine={{ stroke: 'var(--viz-axis)' }} tickLine={false} minTickGap={12} />
            <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ stroke: 'var(--viz-axis)', strokeWidth: 1 }} content={<TipBox title={(k) => (unit === 'month' ? periodLabel(k, unit) : `Week of ${periodLabel(k, unit)}`)} />} />
            {series.map((s, i) => (
              <Line key={s.key} dataKey={s.key} name={s.label} stroke={SLOT(i)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" dot={false}
                activeDot={{ r: 4.5, stroke: 'var(--viz-surface)', strokeWidth: 2 }} isAnimationActive={anim()} animationDuration={800} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** Single-series column chart (ordered bands such as days-to-decision). */
export function Columns({ data, height = 200, name = 'Count' }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -24 }} barCategoryGap="30%">
          <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
          <XAxis dataKey="label" tick={axis} axisLine={{ stroke: 'var(--viz-axis)' }} tickLine={false} interval={0} />
          <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: 'var(--viz-hover)' }} content={<TipBox />} />
          <Bar dataKey="value" name={name} fill={SLOT(0)} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={anim()} animationDuration={700} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Ranked horizontal bars in HTML: label, thin bar, value. One series, one colour. */
export function RankBars({ data, emptyText = 'Nothing to show for these filters.', valueLabel = '' }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length || data.every((d) => !d.value)) return <p className="small muted">{emptyText}</p>;
  return (
    <ul className="viz-rank">
      {data.map((d) => (
        <li key={d.key} title={`${d.label}: ${nf(d.value)}${valueLabel ? ` ${valueLabel}` : ''}`}>
          <span className="viz-rank-label">{d.label}</span>
          <span className="viz-rank-track"><span className="viz-rank-bar" style={{ width: `${(d.value / max) * 100}%`, background: d.fill || SLOT(0), opacity: d.value ? 1 : 0 }} /></span>
          <b className="viz-rank-value">{nf(d.value)}</b>
        </li>
      ))}
    </ul>
  );
}

/** Part-to-whole as one tall segmented bar with its parts labelled. */
export function SegmentBar({ parts, label }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  if (!total) return <p className="small muted">Nothing to show yet.</p>;
  return (
    <div>
      <div className="viz-seg" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
        {parts.filter((p) => p.value > 0).map((p) => {
          const share = (p.value / total) * 100;
          return <span key={p.key} className="viz-seg-part" style={{ flexGrow: p.value, background: p.fill }} title={`${p.label}: ${p.value} (${Math.round(share)}%)`}>{share >= 12 && <em>{Math.round(share)}%</em>}</span>;
        })}
      </div>
      <ul className="viz-legend viz-legend-values">
        {parts.map((p) => <li key={p.key}><span className="viz-swatch" style={{ background: p.fill }} />{p.label}<b>{nf(p.value)}</b></li>)}
      </ul>
    </div>
  );
}

/** Headline figures. */
export function Figures({ figures }) {
  return (
    <div className="viz-figures">
      {figures.map((f) => (
        <div key={f.key} className={`viz-figure ${f.tone ? `is-${f.tone}` : ''}`}>
          <span className="viz-figure-value">{f.value == null ? '—' : f.display || nf(f.value)}</span>
          <span className="viz-figure-label">{f.tone === 'warn' && <AlertTriangle size={13} aria-label="Needs attention" />}{f.tone === 'danger' && <AlertTriangle size={13} aria-label="Problem" />}{f.label}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Forest plot: reporting odds ratio and its 95% range per investigation, on a log scale with
 * the no-difference line at 1. Rows whose whole range sits above 1 are drawn in the series
 * colour; the rest stay grey. Hover or focus a row for the full figures.
 */
export function ForestPlot({ data, onOpen }) {
  const [hover, setHover] = useState(null);
  const { lo, hi, ticks } = useMemo(() => {
    const lows = data.map((d) => d.low); const highs = data.map((d) => d.high);
    const l = Math.min(0.5, ...lows) * 0.85; const h = Math.max(2, ...highs) * 1.15;
    const cand = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
    return { lo: l, hi: h, ticks: cand.filter((t) => t >= l && t <= h) };
  }, [data]);
  const x = (v) => ((Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * 100;
  if (!data.length) return null;
  const active = data.find((d) => d.id === hover);
  return (
    <div className="forest" onMouseLeave={() => setHover(null)}>
      <div className="forest-head" aria-hidden="true">
        <span>Signal</span>
        <span className="forest-axis">{ticks.map((t) => <i key={t} style={{ left: `${x(t)}%` }}>{t}</i>)}</span>
        <span className="num">ROR (95% range)</span>
      </div>
      <ul>
        {data.map((d) => {
          const strong = d.low > 1;
          return (
            <li key={d.id} className={hover === d.id ? 'is-hover' : ''}>
              <button type="button" className="forest-row" onMouseEnter={() => setHover(d.id)} onFocus={() => setHover(d.id)} onBlur={() => setHover(null)} onClick={() => onOpen?.(d)}
                aria-label={`${d.ref} ${d.label}: reporting odds ratio ${d.ror}, 95% range ${d.low} to ${d.high}, ${d.reports} reports${d.evans ? ', meets the Evans screening criteria' : ''}${d.reproduced === 'verified' ? ', independently re-calculated' : ''}. Open investigation.`}>
                <span className="forest-label"><b>{d.ref}</b><span>{d.label}</span></span>
                <span className="forest-strip" aria-hidden="true">
                  {ticks.map((t) => <i key={t} className={t === 1 ? 'forest-one' : 'forest-grid'} style={{ left: `${x(t)}%` }} />)}
                  <span className="forest-ci" style={{ left: `${x(d.low)}%`, width: `${Math.max(0.6, x(d.high) - x(d.low))}%`, background: strong ? SLOT(0) : 'var(--viz-neutral)' }} />
                  <span className="forest-dot" style={{ left: `${x(d.ror)}%`, background: strong ? SLOT(0) : 'var(--viz-neutral)' }} />
                </span>
                <span className="forest-value num"><b>{d.ror}</b> <span className="muted">{d.low}–{d.high}</span></span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="forest-foot">
        <span><span className="viz-swatch" style={{ background: SLOT(0) }} />Whole range above 1</span>
        <span><span className="viz-swatch" style={{ background: 'var(--viz-neutral)' }} />Range includes 1</span>
        <span className="muted">Log scale · line at 1 = reported as often as with other medicines</span>
      </div>
      <div className={`forest-detail ${active ? 'is-on' : ''}`} aria-live="polite">
        {active ? (
          <>
            <b>{active.ref}</b> {active.title} · {nf(active.reports)} reports · PRR {active.prr} · chi² {active.chi2}
            {' · '}{active.evans ? <span className="viz-ok"><CheckCircle2 size={13} />Meets Evans criteria</span> : <span className="muted"><MinusCircle size={13} />Below Evans criteria</span>}
            {' · '}{active.reproduced === 'verified' ? <span className="viz-ok"><CheckCircle2 size={13} />Re-calculated independently</span> : active.reproduced === 'mismatch' ? <span className="viz-bad"><AlertTriangle size={13} />Re-calculation did not match</span> : <span className="muted">Not re-calculated</span>}
          </>
        ) : <span className="muted">Hover or focus a row for its figures. Click to open the investigation.</span>}
      </div>
    </div>
  );
}

/** The table twin of every chart. */
export function DataTable({ rows }) {
  if (!rows?.length) return <p className="small muted">No rows.</p>;
  const cols = Object.keys(rows[0]);
  const isNum = (c) => rows.every((r) => r[c] == null || typeof r[c] === 'number');
  return (
    <div className="table-wrap viz-table">
      <table className="table">
        <thead><tr>{cols.map((c) => <th key={c} className={isNum(c) ? 'num' : ''}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c} className={isNum(c) ? 'num' : ''}>{typeof r[c] === 'number' ? nf(r[c]) : String(r[c] ?? '—')}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

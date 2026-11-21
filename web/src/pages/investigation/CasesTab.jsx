import React, { useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { AlertTriangle, Info, CheckCircle2, FileText } from 'lucide-react';
import { Alert, Card, Empty, Badge, num } from '../../components/ui.jsx';
import { useInspector } from './shared.jsx';

function BarList({ rows, max }) {
  if (!rows?.length) return <p className="small muted">No data.</p>;
  const m = max || Math.max(...rows.map((r) => r.count), 1);
  return (
    <div className="bar-list">{rows.map((r) => (
      <div key={r.key || r.label} className="bar-item">
        <span className="truncate" title={r.label}>{r.label}</span>
        <div className="bar-track"><div className="bar-fill" style={{ width: `${r.count < 5 && r.display?.startsWith('fewer') ? 2 : Math.max(2, (r.count / m) * 100)}%` }} /></div>
        <span className="small num" style={{ textAlign: 'right' }}>{r.display}{r.pct != null ? <span className="muted"> · {r.pct}%</span> : ''}</span>
      </div>
    ))}</div>
  );
}

function TrendChart({ rows }) {
  if (!rows?.length) return null;
  const data = rows.map((r) => ({ year: r.partial ? `${r.year}*` : String(r.year), Reports: r.reports, 'Share of the medicine’s reports (%)': r.sharePct }));
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="year" tick={{ fontSize: 12, fill: 'var(--text-3)' }} tickLine={false} axisLine={{ stroke: 'var(--border)' }} />
          <YAxis yAxisId="l" tick={{ fontSize: 12, fill: 'var(--text-3)' }} tickLine={false} axisLine={false} allowDecimals={false} />
          <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 12, fill: 'var(--text-3)' }} tickLine={false} axisLine={false} unit="%" />
          <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12.5 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar yAxisId="l" dataKey="Reports" fill="var(--accent)" radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Line yAxisId="r" dataKey="Share of the medicine’s reports (%)" stroke="var(--contra)" strokeWidth={2} dot={{ r: 2 }} connectNulls />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Flag({ f }) {
  const Icon = f.level === 'caution' ? AlertTriangle : f.level === 'gap' ? AlertTriangle : Info;
  return <div className="row small" style={{ alignItems: 'flex-start' }}><Icon size={14} style={{ marginTop: 3, flex: 'none', color: f.level === 'info' ? 'var(--text-3)' : 'var(--warn)' }} /><span>{f.text}</span></div>;
}

export default function CasesTab({ data }) {
  const { open } = useInspector();
  const [showAll, setShowAll] = useState(false);
  if (!data?.analysis) return <Empty title="No case analysis yet">Figures appear here after the investigation runs.</Empty>;
  const { analysis, cohort } = data;
  const t = analysis.tables || {};
  const prof = t.sampleProfile || {};
  const sample = cohort?.fda?.sample || [];
  const label = t.label;
  return (
    <div className="stack" style={{ gap: 16 }}>
      {cohort?.fda && !cohort.fda.available && <Alert tone="warn">FDA adverse event reports could not be reached during this run, so case figures are missing.</Alert>}
      <div className="grid grid-4">
        {analysis.metrics.map((m) => (
          <button key={m.id} className={`metric ${m.suppressed ? 'suppressed' : ''}`} onClick={() => open(m.id)} title="How this was calculated">
            <div className="spread"><span className="label">{m.label}</span><span className="cite m">{m.id}</span></div>
            <div className="value">{m.display}</div>
          </button>
        ))}
      </div>
      <p className="tiny muted">Reports are voluntary and unverified, and the number of people taking each medicine is unknown, so these figures describe reporting patterns — not how often reactions happen. Click any figure to see exactly how it was calculated.</p>

      {label && (
        <Card title={<span className="row"><FileText size={16} />Is the reaction in the product label?</span>}>
          {!label.found ? <p className="small muted">No US product label exists for this medicine, so whether the reaction is expected cannot be checked here.</p> : label.listed == null ? <p className="small muted">No specific reaction selected.</p> : (
            <div className="row" style={{ alignItems: 'flex-start' }}>
              {label.listed ? <CheckCircle2 size={18} style={{ color: 'var(--support)', flex: 'none' }} /> : <AlertTriangle size={18} style={{ color: 'var(--warn)', flex: 'none' }} />}
              <div><b>{label.listed ? `Listed in the label${label.boxedWarning ? ', including a boxed warning' : ''} (expected reaction)` : 'Not mentioned in the label sections searched (possibly unexpected)'}</b>
                <div className="small muted">{label.listed ? `Found in: ${label.listedIn.join(', ')}.` : `Searched: ${label.sectionsSearched.join(', ')}.`} {label.title}{label.effective ? `, effective ${label.effective}` : ''}. {label.url && <a href={label.url} target="_blank" rel="noreferrer">Open label</a>}</div></div>
            </div>
          )}
        </Card>
      )}

      {t.trend?.length > 0 && <Card title="Reports over time"><TrendChart rows={t.trend} /><p className="tiny muted">* Current year, not yet complete. The line shows the reports as a share of all reports for the medicine, which adjusts for changes in overall reporting.</p></Card>}

      {t.comparators?.length > 0 && (
        <Card title="Comparison with other medicines" pad={false}>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Medicine</th><th className="num">Reports with the reaction</th><th className="num">All reports</th><th className="num">Share</th><th>Reporting odds ratio</th></tr></thead>
            <tbody>
              {cohort?.fda && <tr><td><b>{data.plan?.drugs?.[0]?.name}</b></td><td className="num">{num(cohort.fda.pairTotal)}</td><td className="num">{num(cohort.fda.drugTotal)}</td><td className="num">{cohort.fda.drugTotal ? `${((cohort.fda.pairTotal / cohort.fda.drugTotal) * 100).toFixed(2)}%` : '—'}</td><td>{analysis.screening?.primary?.valid ? `${analysis.screening.primary.ror} (${analysis.screening.primary.rorLow}–${analysis.screening.primary.rorHigh})` : 'Not calculated'}</td></tr>}
              {t.comparators.map((c) => <tr key={c.name}><td>{c.name}</td><td className="num">{num(c.pairReports)}</td><td className="num">{num(c.drugReports)}</td><td className="num">{c.sharePct != null ? `${c.sharePct}%` : '—'}</td><td>{c.valid ? <button className="cite m" onClick={() => open(c.metricId)}>{c.ror} ({c.rorLow}–{c.rorHigh})</button> : <span className="small muted">{c.reason}</span>}</td></tr>)}
            </tbody>
          </table></div>
        </Card>
      )}

      <div className="grid grid-2">
        <Card title="Seriousness"><BarList rows={t.seriousness} max={cohort?.fda?.pairTotal} /><p className="tiny muted" style={{ marginTop: 8 }}>One report can have several seriousness criteria.</p></Card>
        <Card title="Age (most recent reports)"><BarList rows={t.ageBands} />{prof.n > 0 && <p className="tiny muted" style={{ marginTop: 8 }}>Based on the {prof.n} most recent reports; age missing in {prof.missingAgePct}%.</p>}</Card>
        <Card title="Sex"><BarList rows={t.sex} /></Card>
        <Card title="Who reported"><BarList rows={t.reporters} /></Card>
        <Card title="Countries"><BarList rows={t.countries} /></Card>
        <Card title="All reactions in these reports"><BarList rows={t.coReported} /></Card>
      </div>

      {analysis.quality?.flags?.length > 0 && <Card title="Data quality and bias notes"><div className="stack-sm">{analysis.quality.flags.map((f, i) => <Flag key={i} f={f} />)}</div></Card>}

      {t.orgCases && (
        <Card title="Your organisation’s cases">
          <div className="row-wrap"><Badge tone="accent">{t.orgCases.total} matching</Badge><Badge>{t.orgCases.serious} serious</Badge><Badge>{t.orgCases.fatal} fatal</Badge><span className="small muted">From: {t.orgCases.datasets.join(', ')}</span></div>
        </Card>
      )}

      {sample.length > 0 && (
        <Card title={`Most recent individual reports (${sample.length})`} pad={false} actions={<span className="tiny muted">De-identified · from the FDA public database</span>}>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Report</th><th>Received</th><th>Patient</th><th>Matching reaction</th><th>Role of medicine</th><th>Seriousness</th><th>Medicine stopped / restarted</th></tr></thead>
            <tbody>{(showAll ? sample : sample.slice(0, 15)).map((c) => (
              <tr key={c.id}>
                <td className="mono">{c.id}{prof.duplicateIds?.includes(c.id) && <div><Badge tone="warn">Possible duplicate</Badge></div>}</td>
                <td className="small nowrap">{c.received}</td>
                <td className="small">{[c.age != null ? `${c.age} y` : null, c.sex && c.sex !== 'Unknown' ? c.sex : null, c.country].filter(Boolean).join(' · ') || '—'}</td>
                <td className="small">{c.matchedReactions.map((r) => r.charAt(0) + r.slice(1).toLowerCase()).join(', ') || '—'}{c.reactions.length > c.matchedReactions.length && <div className="tiny muted">+{c.reactions.length - c.matchedReactions.length} other reactions</div>}</td>
                <td className="small">{c.role}{c.otherMedicines > 0 && <div className="tiny muted">{c.otherMedicines} other medicine{c.otherMedicines > 1 ? 's' : ''}</div>}</td>
                <td className="small">{c.fatal ? <Badge tone="danger">Fatal</Badge> : c.seriousness.join(', ') || (c.serious ? 'Serious' : 'Not serious')}</td>
                <td className="small">{[c.action, c.rechallenge].filter(Boolean).join(' · ') || '—'}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {sample.length > 15 && <div style={{ padding: 12 }}><button className="btn btn-sm" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Show fewer' : `Show all ${sample.length}`}</button></div>}
        </Card>
      )}
    </div>
  );
}

import React, { useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { AlertTriangle, Info, CheckCircle2, FileText, Boxes, Building2, Files, GitCompareArrows, Globe2, HeartPulse, Hourglass, LineChart, List, Scale, Stethoscope, Timer, Users, Box } from 'lucide-react';
import { Alert, Card, Empty, Badge, num } from '../../components/ui.jsx';
import { useInspector } from './shared.jsx';
import ChartSlot from '../../components/motion/ChartSlot.jsx';
import { prefersReducedMotion } from '../../hooks/motion.js';

function BarList({ rows, max }) {
  if (!rows?.length) return <p className="small muted">No data.</p>;
  const m = max || Math.max(...rows.map((r) => r.count), 1);
  return (
    <div className="bar-list" data-reveal="fade">{rows.map((r, i) => (
      <div key={r.key || r.label} className="bar-item" style={{ '--i': i }}>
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
          <Bar yAxisId="l" dataKey="Reports" fill="var(--accent)" radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={!prefersReducedMotion()} animationDuration={900} animationEasing="ease-out" />
          <Line yAxisId="r" dataKey="Share of the medicine’s reports (%)" stroke="var(--contra)" strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={!prefersReducedMotion()} animationBegin={500} animationDuration={800} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Flag({ f }) {
  const Icon = f.level === 'caution' ? AlertTriangle : f.level === 'gap' ? AlertTriangle : Info;
  return <div className="row small" style={{ alignItems: 'flex-start' }}><Icon size={14} style={{ marginTop: 3, flex: 'none', color: f.level === 'info' ? 'var(--text-3)' : 'var(--warn)' }} /><span>{f.text}</span></div>;
}

/** "10.06 (95% range 8.01–12.63); chi-squared 522.7" → ["10.06", "95% range 8.01–12.63 · chi-squared 522.7"]: one big number per tile. */
function splitFigure(display, suppressed) {
  const t = String(display ?? '');
  const open = t.indexOf(' (');
  if (suppressed || open < 1) return [t, null];
  const close = t.indexOf(')', open);
  if (close < 0) return [t, null];
  const inner = t.slice(open + 2, close).trim();
  const rest = t.slice(close + 1).replace(/^[;,\s]+/, '').trim();
  return [t.slice(0, open), [inner, rest].filter(Boolean).join(' · ')];
}

const EPONYMS = { 'stevens-johnson': 'Stevens-Johnson', 'guillain-barre': 'Guillain-Barré', lyell: 'Lyell', reye: 'Reye' };
const cap = (t) => { if (!t) return t; let s = t.toLowerCase(); for (const [k, v] of Object.entries(EPONYMS)) s = s.replace(k, v); return s.charAt(0).toUpperCase() + s.slice(1); };
const ageBand = (a) => (a == null ? 'age not given' : a < 18 ? 'children' : a < 65 ? 'adults 18–64' : 'adults 65 and over');

/**
 * Groups of similar reports: same matched reaction, age group and seriousness.
 * A plain, repeatable grouping of the reports shown below — not a statistical model.
 */
export function caseGroups(sample, duplicateIds = []) {
  const dup = new Set(duplicateIds);
  const groups = new Map();
  for (const c of sample) {
    if (dup.has(c.id)) continue;
    const reaction = cap(c.matchedReactions?.[0]) || 'Other reactions';
    const sev = c.fatal ? 'fatal outcome' : c.serious ? 'serious' : 'not serious';
    const key = `${reaction}|${ageBand(c.age)}|${sev}`;
    if (!groups.has(key)) groups.set(key, { key, reaction, age: ageBand(c.age), severity: sev, ids: [], sexes: {}, other: {} });
    const g = groups.get(key);
    g.ids.push(c.id);
    if (c.sex && c.sex !== 'Unknown') g.sexes[c.sex] = (g.sexes[c.sex] || 0) + 1;
    // Other reactions on the same report, counted once per report.
    const matched = new Set((c.matchedReactions || []).map((m) => String(m).toUpperCase()));
    const others = new Set((c.reactions || []).map((r) => String(typeof r === 'string' ? r : r?.term || '').toUpperCase()).filter((t) => t && !matched.has(t)));
    for (const t of others) g.other[t] = (g.other[t] || 0) + 1;
  }
  const total = sample.length - sample.filter((c) => dup.has(c.id)).length;
  return [...groups.values()].filter((g) => g.ids.length >= 2).sort((a, b) => b.ids.length - a.ids.length).slice(0, 6).map((g) => {
    const sexTotal = Object.values(g.sexes).reduce((n, v) => n + v, 0);
    const [topSex, topSexN] = Object.entries(g.sexes).sort((a, b) => b[1] - a[1])[0] || [];
    const [topOther, topOtherN] = Object.entries(g.other).sort((a, b) => b[1] - a[1])[0] || [];
    return {
      ...g, count: g.ids.length, share: total ? Math.round((g.ids.length / total) * 100) : 0,
      sex: topSex && topSexN / sexTotal >= 0.6 ? `mostly ${topSex.toLowerCase()}` : sexTotal ? 'both sexes' : null,
      alsoReported: topOther && topOtherN >= 2 ? `${cap(topOther)} also reported in ${topOtherN}` : null,
    };
  });
}

function Onset({ org }) {
  const o = org?.onset;
  if (!o || !o.withDates) {
    return (
      <Card icon={Timer} title="Time from starting the medicine to the reaction">
        <p className="small" style={{ color: 'var(--text-2)' }}>The public FDA reports do not include the date the reaction started, so this cannot be calculated from them.
          {org ? ' None of your organisation’s matching cases record both a medicine start date and a reaction date.' : ''} It is calculated from your organisation’s case data when both dates are uploaded.</p>
      </Card>
    );
  }
  const median = o.medianDays === 0 ? 'the same day' : o.medianDays === 1 ? '1 day' : `${o.medianDays} days`;
  return (
    <Card icon={Timer} title="Time from starting the medicine to the reaction">
      <div className="onset-head"><span className="onset-median">{median}</span><span className="small muted">median time to reaction{o.quartiles ? ` · half of cases between ${o.quartiles[0]} and ${o.quartiles[1]} days` : ''}</span></div>
      <BarList rows={o.bands.map((b) => ({ label: b.label, count: b.count, display: String(b.count) }))} />
      <p className="tiny muted" style={{ marginTop: 8 }}>From {o.withDates} of your organisation’s cases that record both dates.{o.notRecorded ? ` ${o.notRecorded} without both dates are not counted.` : ''}{o.invalid ? ` ${o.invalid} where the medicine was recorded as starting after the reaction are not counted.` : ''}</p>
    </Card>
  );
}

export default function CasesTab({ data }) {
  const { open } = useInspector();
  const [showAll, setShowAll] = useState(false);
  const [group, setGroup] = useState(null);
  if (!data?.analysis) return <Empty title="No case analysis yet">Figures appear here after the investigation runs.</Empty>;
  const { analysis, cohort } = data;
  const t = analysis.tables || {};
  const prof = t.sampleProfile || {};
  const sample = cohort?.fda?.sample || [];
  const label = t.label;
  return (
    <div className="stack stack-lg">
      {cohort?.fda && !cohort.fda.available && <Alert tone="warn">FDA adverse event reports could not be reached during this run, so case figures are missing.</Alert>}
      <div className="grid grid-4" data-reveal-stagger>
        {analysis.metrics.map((m) => (
          <button key={m.id} className={`metric ${m.suppressed ? 'suppressed' : ''}`} onClick={() => open(m.id)} title="How this was calculated">
            <div className="spread"><span className="label">{m.label}</span><span className="cite m">{m.id}</span></div>
            {(() => { const [main, sub] = splitFigure(m.display, m.suppressed); return <><div className="value">{main}</div>{sub && <div className="value-sub">{sub}</div>}</>; })()}
          </button>
        ))}
      </div>
      <p className="tiny muted">Reports are voluntary and unverified, and the number of people taking each medicine is unknown, so these figures describe reporting patterns — not how often reactions happen. Click any figure to see exactly how it was calculated.</p>

      {analysis.reproducibility && analysis.reproducibility.status !== 'nothing_to_check' && (
        <Card icon={Box} title="Independent re-calculation" actions={<Badge tone={{ verified: 'ok', mismatch: 'danger' }[analysis.reproducibility.status] || ''}>{{ verified: 'Reproduced', mismatch: 'Differences found', not_run: 'Not run' }[analysis.reproducibility.status]}</Badge>}>
          <p className="small">{analysis.reproducibility.message}</p>
          {analysis.reproducibility.rows?.length > 0 && (
            <div className="stack-sm" style={{ marginTop: 8 }}>{analysis.reproducibility.rows.map((r) => (
              <div key={r.id} className="spread small" style={{ borderTop: '1px solid var(--border)', paddingTop: 6 }}>
                <span><span className="cite m">{r.id}</span> {r.label}</span>
                <span className="tiny">{r.match ? <><CheckCircle2 size={13} style={{ verticalAlign: '-2px' }} /> {r.independent}</> : <b>{r.note || `Independent: ${r.independent}`}</b>}</span>
              </div>
            ))}</div>
          )}
          {analysis.reproducibility.where && <p className="tiny muted" style={{ marginTop: 8 }}>Run in: {analysis.reproducibility.where}. A second implementation (Python, standard library only) received only the four counts of each table.</p>}
        </Card>
      )}

      {label && (
        <Card icon={FileText} title="Is the reaction in the product label?">
          {!label.found ? <p className="small muted">No US product label exists for this medicine, so whether the reaction is expected cannot be checked here.</p> : label.listed == null ? <p className="small muted">No specific reaction selected.</p> : (
            <div className="row" style={{ alignItems: 'flex-start' }}>
              {label.listed ? <CheckCircle2 size={18} style={{ color: 'var(--support)', flex: 'none' }} /> : <AlertTriangle size={18} style={{ color: 'var(--warn)', flex: 'none' }} />}
              <div><b>{label.listed ? `Listed in the label${label.boxedWarning ? ', including a boxed warning' : ''} (expected reaction)` : 'Not mentioned in the label sections searched (possibly unexpected)'}</b>
                <div className="small muted">{label.listed ? `Found in: ${label.listedIn.join(', ')}.` : `Searched: ${label.sectionsSearched.join(', ')}.`} {label.title}{label.effective ? `, effective ${label.effective}` : ''}. {label.url && <a href={label.url} target="_blank" rel="noreferrer">Open label</a>}</div></div>
            </div>
          )}
        </Card>
      )}

      {t.trend?.length > 0 && <div data-reveal><Card icon={LineChart} title="Reports over time"><ChartSlot height={260}><TrendChart rows={t.trend} /></ChartSlot><p className="tiny muted">* Current year, not yet complete. The line shows the reports as a share of all reports for the medicine, which adjusts for changes in overall reporting.</p></Card></div>}

      {t.comparators?.length > 0 && (
        <Card icon={GitCompareArrows} title="Comparison with other medicines" pad={false}>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Medicine</th><th className="num">Reports with the reaction</th><th className="num">All reports</th><th className="num">Share</th><th>Reporting odds ratio</th></tr></thead>
            <tbody>
              {cohort?.fda && <tr><td><b>{data.plan?.drugs?.[0]?.name}</b></td><td className="num">{num(cohort.fda.pairTotal)}</td><td className="num">{num(cohort.fda.drugTotal)}</td><td className="num">{cohort.fda.drugTotal ? `${((cohort.fda.pairTotal / cohort.fda.drugTotal) * 100).toFixed(2)}%` : '—'}</td><td>{analysis.screening?.primary?.valid ? `${analysis.screening.primary.ror} (${analysis.screening.primary.rorLow}–${analysis.screening.primary.rorHigh})` : 'Not calculated'}</td></tr>}
              {t.comparators.map((c) => <tr key={c.name}><td>{c.name}</td><td className="num">{num(c.pairReports)}</td><td className="num">{num(c.drugReports)}</td><td className="num">{c.sharePct != null ? `${c.sharePct}%` : '—'}</td><td>{c.valid ? <button className="cite m" onClick={() => open(c.metricId)}>{c.ror} ({c.rorLow}–{c.rorHigh})</button> : <span className="small muted">{c.reason}</span>}</td></tr>)}
            </tbody>
          </table></div>
        </Card>
      )}

      <div className="grid grid-2" data-reveal-stagger>
        <Card icon={HeartPulse} title="Seriousness"><BarList rows={t.seriousness} max={cohort?.fda?.pairTotal} /><p className="tiny muted" style={{ marginTop: 8 }}>One report can have several seriousness criteria.</p></Card>
        <Card icon={Hourglass} title="Age (most recent reports)"><BarList rows={t.ageBands} />{prof.n > 0 && <p className="tiny muted" style={{ marginTop: 8 }}>Based on the {prof.n} most recent reports; age missing in {prof.missingAgePct}%.</p>}</Card>
        <Card icon={Users} title="Sex"><BarList rows={t.sex} /></Card>
        <Card icon={Stethoscope} title="Who reported"><BarList rows={t.reporters} /></Card>
        <Card icon={Globe2} title="Countries"><BarList rows={t.countries} /></Card>
        <Card icon={List} title="All reactions in these reports"><BarList rows={t.coReported} /></Card>
      </div>

      {analysis.quality?.flags?.length > 0 && <Card icon={Scale} title="Data quality and bias notes"><div className="stack-sm">{analysis.quality.flags.map((f, i) => <Flag key={i} f={f} />)}</div></Card>}

      <Onset org={t.orgCases} />

      {(() => {
        const groups = caseGroups(sample, prof.duplicateIds || []);
        if (!groups.length) return null;
        return (
          <Card icon={Boxes} title="Groups of similar reports" actions={<span className="tiny muted">Same reaction, age group and seriousness</span>}>
            <div className="case-groups">{groups.map((g) => (
              <button key={g.key} className={`case-group ${group?.key === g.key ? 'on' : ''}`} onClick={() => { setGroup(group?.key === g.key ? null : g); setShowAll(true); }} aria-pressed={group?.key === g.key}>
                <span className="case-group-n">{g.count}</span>
                <span className="case-group-text"><b>{g.reaction}</b><span>{[g.age, g.severity, g.sex].filter(Boolean).join(' · ')}</span>{g.alsoReported && <span className="muted">{g.alsoReported}</span>}</span>
                <span className="case-group-share">{g.share}%</span>
              </button>
            ))}</div>
            <p className="tiny muted" style={{ marginTop: 8 }}>Groups the {sample.length} most recent reports listed below{prof.duplicateIds?.length ? ', leaving out possible duplicates' : ''}. Select a group to show only those reports.</p>
          </Card>
        );
      })()}

      {t.orgCases && (
        <Card icon={Building2} title="Your organisation’s cases">
          <div className="row-wrap"><Badge tone="accent">{t.orgCases.total} matching</Badge><Badge>{t.orgCases.serious} serious</Badge><Badge>{t.orgCases.fatal} fatal</Badge><span className="small muted">From: {t.orgCases.datasets.join(', ')}</span></div>
        </Card>
      )}

      {sample.length > 0 && (
        <Card icon={Files} title={group ? `Reports in this group (${group.count})` : `Most recent individual reports (${sample.length})`} pad={false} actions={group ? <button className="btn btn-sm" onClick={() => setGroup(null)}>Show all reports</button> : <span className="tiny muted">De-identified · from the FDA public database</span>}>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Report</th><th>Received</th><th>Patient</th><th>Matching reaction</th><th>Role of medicine</th><th>Seriousness</th><th>Medicine stopped / restarted</th></tr></thead>
            <tbody data-reveal-stagger>{(group ? sample.filter((c) => group.ids.includes(c.id)) : showAll ? sample : sample.slice(0, 15)).map((c) => (
              <tr key={c.id}>
                <td className="mono">{c.id}{prof.duplicateIds?.includes(c.id) && <div><Badge tone="warn">Possible duplicate</Badge></div>}</td>
                <td className="small nowrap">{c.received}</td>
                <td className="small nowrap">{[c.age != null ? `${c.age} y` : null, c.sex && c.sex !== 'Unknown' ? c.sex : null, c.country].filter(Boolean).join(' · ') || '—'}</td>
                <td className="small">{c.matchedReactions.map((r) => r.charAt(0) + r.slice(1).toLowerCase()).join(', ') || '—'}{c.reactions.length > c.matchedReactions.length && <div className="tiny muted">+{c.reactions.length - c.matchedReactions.length} other reactions</div>}</td>
                <td className="small">{c.role}{c.otherMedicines > 0 && <div className="tiny muted">{c.otherMedicines} other medicine{c.otherMedicines > 1 ? 's' : ''}</div>}</td>
                <td className="small">{c.fatal ? <Badge tone="danger">Fatal</Badge> : c.seriousness.join(', ') || (c.serious ? 'Serious' : 'Not serious')}</td>
                <td className="small">{[c.action, c.rechallenge].filter(Boolean).join(' · ') || '—'}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {!group && sample.length > 15 && <div style={{ padding: 12 }}><button className="btn btn-sm" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Show fewer' : `Show all ${sample.length}`}</button></div>}
        </Card>
      )}
    </div>
  );
}

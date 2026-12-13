import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BarChart3, SlidersHorizontal, Save, Download, Printer, ChevronUp, ChevronDown, X, Lock, Table2, LineChart as LineIcon, Plus, Share2, Trash2,
  ChevronsUpDown, Check, Sparkles, Users, Gauge, Activity, ScrollText, Scale, ShieldCheck, Pill, Stethoscope, Clock, Coins, FolderSearch, Layers, Library,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Button, Modal, Field, Dropdown, Loading, Alert, useAction, useToast, timeAgo } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';
import { ReportDownloadDialog } from '../components/DownloadDialog.jsx';
import { Figures, RankBars, StackedBars, TrendLines, Columns, ForestPlot, SegmentBar, DataTable, periodLabel } from '../components/charts/ReportCharts.jsx';
import '../reports.css';

const ICON = { kpis: Gauge, status_mix: FolderSearch, priority_open: Layers, throughput: Activity, signal_strength: BarChart3, assessment_mix: Scale, evidence_balance: Scale,
  source_mix: Library, verification: ShieldCheck, top_medicines: Pill, top_reactions: Stethoscope, run_outcomes: Sparkles, review_turnaround: Clock, workload: Users,
  audit_activity: ScrollText, usage_cost: Coins };
const WIDE = new Set(['kpis', 'signal_strength', 'throughput', 'run_outcomes', 'audit_activity', 'review_turnaround']);
const PERIODS = [[30, '30 days'], [90, '90 days'], [182, '6 months'], [365, '12 months']];
const PRIORITIES = [['urgent', 'Urgent'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low']];
const days = (d) => (d == null ? '—' : d < 1 ? 'Under 1 day' : `${d} ${d === 1 ? 'day' : 'days'}`);
const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - (n - 1) * 864e5));
const periodOf = (f) => (f?.period === 'custom' ? 'custom' : Number.isInteger(f?.period) ? f.period : (f?.from ? 'custom' : 90));

/* ─── How each widget is drawn ─────────────────────────────────────────────── */
const allZero = (res) => !res.data?.length || res.data.every((d) => res.series.every((s) => !d[s.key]));
const NONE = <p className="small muted">Nothing in this period for these filters.</p>;
function WidgetBody({ id, res, onOpenInvestigation }) {
  if (['priority_open', 'throughput', 'audit_activity'].includes(id) && allZero(res)) return NONE;
  switch (id) {
    case 'kpis': return <Figures figures={res.figures} />;
    case 'status_mix': case 'assessment_mix': case 'source_mix': case 'top_medicines': case 'top_reactions':
      return <RankBars data={res.data} valueLabel="investigations" />;
    case 'priority_open': return <StackedBars horizontal data={res.data} series={res.series} labelWidth={74} />;
    case 'workload': return res.data.length ? <StackedBars horizontal data={res.data} series={res.series} labelWidth={130} /> : <p className="small muted">No open investigations for these filters.</p>;
    case 'evidence_balance': return res.data.length ? <StackedBars horizontal data={res.data} series={res.series} labelWidth={112} /> : <p className="small muted">No finished runs for these filters yet.</p>;
    case 'throughput': return <TrendLines data={res.data} series={res.series} unit={res.unit} />;
    case 'audit_activity': return <StackedBars data={res.data} series={res.series} unit={res.unit} />;
    case 'signal_strength':
      return res.data.length ? (
        <>
          <ForestPlot data={res.data} onOpen={onOpenInvestigation} />
          {res.withoutFigures > 0 && <p className="tiny muted" style={{ marginTop: 8 }}>{res.withoutFigures} other investigation{res.withoutFigures === 1 ? '' : 's'} had too few reports for a ratio, or no reaction was set.</p>}
        </>
      ) : <p className="small muted">No investigation with calculated ratios matches these filters yet.</p>;
    case 'verification': {
      const tone = { supported: 'var(--viz-good)', partly: 'var(--viz-warn)', removed: 'var(--viz-bad)', verified: 'var(--viz-good)', mismatch: 'var(--viz-bad)', not_run: 'var(--viz-neutral)' };
      return (
        <div className="rep-split">
          <div>
            <h4 className="rep-sub">Statements in latest briefs{res.confirmedPct != null && <span>{res.confirmedPct}% of kept statements fully confirmed</span>}</h4>
            <SegmentBar label="Statements" parts={res.statements.map((p) => ({ ...p, fill: tone[p.key] }))} />
          </div>
          <div>
            <h4 className="rep-sub">Independent re-calculation of ratios</h4>
            <SegmentBar label="Re-calculation" parts={res.reproduction.map((p) => ({ ...p, fill: tone[p.key] }))} />
          </div>
        </div>
      );
    }
    case 'run_outcomes':
      return (
        <>
          <Figures figures={[
            { key: 'runs', label: 'Runs in the period', value: res.summary.runs },
            { key: 'ok', label: 'Finished', value: res.summary.successPct, display: res.summary.successPct == null ? '—' : `${res.summary.successPct}%` },
            { key: 'time', label: 'Typical run time', value: res.summary.medianMinutes, display: res.summary.medianMinutes == null ? '—' : `${res.summary.medianMinutes} min` },
          ]} />
          <div style={{ marginTop: 16 }}>{allZero(res) ? NONE : <StackedBars data={res.data} series={res.series} unit={res.unit} status />}</div>
        </>
      );
    case 'review_turnaround': {
      const s = res.summary;
      return (
        <>
          <Figures figures={[
            { key: 'd', label: 'Decisions in the period', value: s.decisions },
            { key: 'm', label: 'Typical time to decision', value: s.medianDays, display: days(s.medianDays) },
            { key: 'p', label: '9 in 10 decided within', value: s.p90Days, display: days(s.p90Days) },
            { key: 'w', label: 'Waiting now', value: s.waiting, tone: s.oldestWaitingDays > 7 ? 'warn' : null },
          ]} />
          <div className="rep-split" style={{ marginTop: 16 }}>
            <div><h4 className="rep-sub">Days from sending for review to decision</h4><Columns data={res.histogram} name="Decisions" /></div>
            <div>
              <h4 className="rep-sub">Decisions made</h4><RankBars data={res.outcomes} emptyText="No decisions in this period." />
              <h4 className="rep-sub" style={{ marginTop: 18 }}>How long briefs have been waiting</h4><RankBars data={res.queue} emptyText="Nothing is waiting for review." />
            </div>
          </div>
        </>
      );
    }
    case 'usage_cost':
      return (
        <>
          <Figures figures={[
            { key: 'r', label: 'Runs', value: res.total.runs },
            { key: 'c', label: 'Language-model requests', value: res.total.calls },
            { key: 'u', label: 'Estimated cost', value: res.total.usd, display: `$${res.total.usd.toFixed(2)}` },
          ]} />
          {res.data.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <h4 className="rep-sub">Estimated cost per month (USD)</h4>
              <Columns data={res.data.map((d) => ({ key: d.period, label: periodLabel(d.period, 'month'), value: d.usd }))} name="Estimated cost (USD)" height={180} />
            </div>
          )}
        </>
      );
    default: return null;
  }
}

function WidgetCard({ widget, wide, res, loading, customising, index, count, onMove, onRemove, onOpenInvestigation }) {
  const [table, setTable] = useState(false);
  const Icon = ICON[widget.id] || BarChart3;
  const hasTable = res && !res.locked && !res.error && res.rows?.length > 0 && widget.id !== 'kpis';
  return (
    <div className={`rep-cell ${wide ? 'is-wide' : ''}`}>
      <Card icon={Icon} title={widget.title} className={`rep-card ${loading ? 'is-stale' : ''}`} actions={(
        <>
          {hasTable && <Button size="sm" variant="ghost" icon={table ? LineIcon : Table2} onClick={() => setTable((t) => !t)} aria-pressed={table} className="no-print">{table ? 'Chart' : 'Table'}</Button>}
          {customising && (
            <span className="rep-move no-print">
              <Button size="sm" variant="ghost" icon={ChevronUp} disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move ${widget.title} up`} />
              <Button size="sm" variant="ghost" icon={ChevronDown} disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`Move ${widget.title} down`} />
              <Button size="sm" variant="ghost" icon={X} onClick={onRemove} aria-label={`Remove ${widget.title}`} />
            </span>
          )}
        </>
      )}>
        <p className="rep-desc">{widget.description}{widget.period && <span className="rep-period"> · uses the period</span>}</p>
        {!res ? <Loading lines={3} />
          : res.locked ? <div className="rep-locked"><Lock size={15} />Not available for your role. It stays in the report for people whose role allows it.</div>
            : res.error ? <Alert tone="warn">{res.error}</Alert>
              : table ? <DataTable rows={res.rows} /> : <WidgetBody id={widget.id} res={res} onOpenInvestigation={onOpenInvestigation} />}
      </Card>
    </div>
  );
}

/* ─── Page ─────────────────────────────────────────────────────────────────── */
export default function Reports() {
  const { can, org } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [catalog, setCatalog] = useState(null);
  const [saved, setSaved] = useState([]);
  const [def, setDef] = useState(null); // { id?, source, name, description, widgets, filters, shared, canEdit, canDelete }
  const [dirty, setDirty] = useState(false);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [customising, setCustomising] = useState(false);
  const [saving, setSaving] = useState(null);
  const [run, busy] = useAction();
  const reqId = useRef(0);

  const loadSaved = useCallback(() => api.get('/reports/saved').then(setSaved).catch(() => {}), []);
  useEffect(() => { api.get('/reports/catalog').then(setCatalog).catch((e) => toast(e.message, 'error')); loadSaved(); }, [loadSaved, toast]);

  const widgetsById = useMemo(() => new Map((catalog?.widgets || []).map((w) => [w.id, w])), [catalog]);

  // Pick what to open: ?report=<saved id>, ?preset=<id>, otherwise the preset for this role.
  useEffect(() => {
    if (!catalog) return;
    const rid = params.get('report');
    const pid = params.get('preset');
    if (rid) {
      const s = saved.find((x) => x.id === rid);
      if (s) { setDef({ ...s, source: 'saved' }); setDirty(false); return; }
      if (!saved.length) return; // still loading
    }
    const p = catalog.presets.find((x) => x.id === pid) || catalog.presets.find((x) => x.id === catalog.suggested) || catalog.presets[0];
    setDef({ source: 'preset', presetId: p.id, name: p.name, description: p.description, widgets: p.widgets, filters: { ...(p.filters || {}) }, shared: false, canEdit: false });
    setDirty(false);
  }, [catalog, params, saved]);

  // Compute whenever the widgets or filters change; keep the last result visible meanwhile.
  useEffect(() => {
    if (!def?.widgets?.length) { setResult(null); return undefined; }
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(() => {
      api.post('/reports/run', { widgets: def.widgets, filters: def.filters || {} })
        .then((r) => { if (id === reqId.current) setResult(r); })
        .catch((e) => { if (id === reqId.current) toast(e.message, 'error'); })
        .finally(() => { if (id === reqId.current) setLoading(false); });
    }, 220);
    return () => clearTimeout(t);
  }, [def?.widgets, def?.filters, toast]);

  const change = (patch) => { setDef((d) => ({ ...d, ...patch })); setDirty(true); };
  const setFilter = (patch) => change({ filters: { ...(def.filters || {}), ...patch } });
  const toggleWidget = (id) => change({ widgets: def.widgets.includes(id) ? def.widgets.filter((x) => x !== id) : [...def.widgets, id] });
  const move = (i, dir) => { const w = [...def.widgets]; const j = i + dir; [w[i], w[j]] = [w[j], w[i]]; change({ widgets: w }); };
  const open = (q) => { setCustomising(false); setParams(q, { replace: false }); };

  const doSave = async ({ name, description, shared, asNew }) => {
    const body = { name, description, widgets: def.widgets, filters: def.filters || {}, shared };
    const r = await run(() => (def.source === 'saved' && def.canEdit && !asNew ? api.patch(`/reports/saved/${def.id}`, body) : api.post('/reports/saved', body)), 'Report saved');
    if (!r) return;
    setSaving(null);
    await loadSaved();
    setParams({ report: r.id });
    setDef({ ...r, source: 'saved' });
    setDirty(false);
  };
  const doDelete = async () => {
    if (!window.confirm(`Delete the report "${def.name}"?`)) return;
    const ok = await run(() => api.del(`/reports/saved/${def.id}`), 'Report deleted');
    if (ok) { await loadSaved(); setParams({}); }
  };
  const [downloading, setDownloading] = useState(false);

  if (!catalog || !def) return <div className="content"><Loading /></div>;
  // Half-width cards pair up in order; one left without a partner takes the full row.
  const wideness = [];
  for (let i = 0; i < def.widgets.length; i++) {
    if (WIDE.has(def.widgets[i])) { wideness[i] = true; continue; }
    if (i + 1 < def.widgets.length && !WIDE.has(def.widgets[i + 1])) { wideness[i] = false; wideness[i + 1] = false; i++; continue; }
    wideness[i] = true;
  }
  const f = def.filters || {};
  const period = periodOf(f);
  const mine = saved.filter((s) => s.mine);
  const shared = saved.filter((s) => !s.mine);
  const roleName = org?.role;

  return (
    <div className="content reports-page">
      <div className="page-head">
        <div>
          <RevealHeading as="h1" text="Reports" />
          <p data-reveal="fade" style={{ '--d': '220ms' }}>Build your own report from charts, figures and tables. Everything is calculated from the investigations your role lets you see.</p>
        </div>
        <div className="row no-print">
          <Button icon={SlidersHorizontal} variant={customising ? 'primary' : undefined} onClick={() => setCustomising((c) => !c)} aria-pressed={customising}>{customising ? 'Done' : 'Customise'}</Button>
          <Button icon={Save} onClick={() => setSaving({ name: def.source === 'saved' ? def.name : `${def.name}${def.source === 'preset' ? '' : ' (copy)'}`, description: def.description || '', shared: !!def.shared })}>Save</Button>
          {can('report.export') && <Button icon={Download} onClick={() => setDownloading(true)} disabled={!def.widgets.length}>Download</Button>}
          <Button icon={Printer} onClick={() => window.print()} aria-label="Print this page">Print</Button>
        </div>
      </div>

      {/* Which report */}
      <div className="rep-bar">
        <Dropdown align="left" trigger={({ toggle }) => (
          <button type="button" className="rep-picker" onClick={toggle} aria-haspopup="menu">
            <span className="rep-picker-name">{def.name}{dirty && <em> · edited</em>}</span>
            <ChevronsUpDown size={16} />
          </button>
        )}>
          <div className="menu-label">Starting points</div>
          {catalog.presets.map((p) => (
            <button key={p.id} onClick={() => open({ preset: p.id })}>
              {def.source === 'preset' && def.presetId === p.id ? <Check size={15} /> : <BarChart3 size={15} />}{p.name}{p.forYourRole && <span className="menu-hint">for your role</span>}
            </button>
          ))}
          {mine.length > 0 && <div className="menu-label">Your reports</div>}
          {mine.map((s) => <button key={s.id} onClick={() => open({ report: s.id })}>{def.id === s.id ? <Check size={15} /> : <Save size={15} />}{s.name}{s.shared && <span className="menu-hint">shared</span>}</button>)}
          {shared.length > 0 && <div className="menu-label">Shared in your organisation</div>}
          {shared.map((s) => <button key={s.id} onClick={() => open({ report: s.id })}>{def.id === s.id ? <Check size={15} /> : <Share2 size={15} />}{s.name}<span className="menu-hint">{s.ownerName}</span></button>)}
        </Dropdown>
        <p className="rep-bar-desc">
          {def.description}
          {def.source === 'saved' && <span className="muted"> · {def.mine ? 'Yours' : `By ${def.ownerName}`}{def.shared ? ', shared with the organisation' : ', private'} · updated {timeAgo(def.updatedAt)}</span>}
          {def.source === 'preset' && roleName && <span className="muted"> · a starting point; customise and save it as your own</span>}
        </p>
        {def.source === 'saved' && def.canDelete && <Button size="sm" variant="ghost" icon={Trash2} onClick={doDelete} className="no-print">Delete</Button>}
      </div>

      {/* One filter row scopes every chart */}
      <div className="rep-filters no-print" role="group" aria-label="Report filters">
        <div className="rep-filter">
          <span className="rep-filter-label">Period</span>
          <div className="seg">
            {PERIODS.map(([d, label]) => <button key={d} type="button" className={period === d ? 'on' : ''} onClick={() => setFilter({ period: d, from: undefined, to: undefined })}>{label}</button>)}
            <button type="button" className={period === 'custom' ? 'on' : ''} onClick={() => setFilter({ period: 'custom', from: result?.filters?.from || daysAgo(90), to: result?.filters?.to || iso(new Date()) })}>Custom</button>
          </div>
          {period === 'custom' && (
            <span className="rep-dates">
              <input type="date" className="input" value={f.from || ''} max={f.to || undefined} onChange={(e) => setFilter({ from: e.target.value })} aria-label="From" />
              <span className="muted">to</span>
              <input type="date" className="input" value={f.to || ''} min={f.from || undefined} onChange={(e) => setFilter({ to: e.target.value })} aria-label="To" />
            </span>
          )}
        </div>
        <div className="rep-filter">
          <span className="rep-filter-label">Investigations</span>
          <div className="seg">
            <button type="button" className={f.owner !== 'me' ? 'on' : ''} onClick={() => setFilter({ owner: 'all' })}>All I can see</button>
            <button type="button" className={f.owner === 'me' ? 'on' : ''} onClick={() => setFilter({ owner: 'me' })}>Mine</button>
          </div>
        </div>
        <div className="rep-filter">
          <span className="rep-filter-label">Priority</span>
          <div className="seg">
            {PRIORITIES.map(([k, label]) => {
              const on = (f.priority || []).includes(k);
              return <button key={k} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => setFilter({ priority: on ? f.priority.filter((x) => x !== k) : [...(f.priority || []), k] })}>{label}</button>;
            })}
          </div>
        </div>
        <div className="rep-filter">
          <span className="rep-filter-label">Medicine</span>
          <input className="input rep-med" placeholder="Any medicine" value={f.medicine || ''} onChange={(e) => setFilter({ medicine: e.target.value })} aria-label="Medicine" />
        </div>
        <label className="rep-check"><input type="checkbox" checked={!!f.includeArchived} onChange={(e) => setFilter({ includeArchived: e.target.checked })} />Include archived</label>
      </div>

      {customising && (
        <div className="rep-customise no-print">
          <div className="rep-customise-head"><b>Charts and figures</b><span className="muted small">Click to add or remove. Use the arrows on each card to reorder.</span></div>
          <div className="rep-chips">
            {catalog.widgets.map((w) => {
              const on = def.widgets.includes(w.id);
              const I = ICON[w.id] || BarChart3;
              return (
                <button key={w.id} type="button" className={`rep-chip ${on ? 'on' : ''}`} disabled={!w.available} aria-pressed={on} onClick={() => toggleWidget(w.id)}
                  title={w.available ? w.description : 'Your role does not include the permission this needs.'}>
                  {w.available ? (on ? <Check size={14} /> : <Plus size={14} />) : <Lock size={14} />}<I size={14} />{w.title}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {result?.filters && <p className="rep-scope small muted">Period {new Date(result.filters.from).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} – {new Date(result.filters.to).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · generated {new Date(result.generatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}{roleName ? ` · as ${roleName}` : ''}</p>}

      {def.widgets.length === 0 ? (
        <div className="card card-pad rep-empty"><BarChart3 size={22} /><div><b>This report is empty.</b><p className="small muted">Choose Customise and add charts and figures.</p></div><Button icon={SlidersHorizontal} onClick={() => setCustomising(true)}>Customise</Button></div>
      ) : (
        <div className="rep-grid">
          {def.widgets.map((id, i) => {
            const w = widgetsById.get(id);
            if (!w) return null;
            return <WidgetCard key={id} widget={w} wide={wideness[i]} res={result?.results?.[id]} loading={loading} customising={customising} index={i} count={def.widgets.length}
              onMove={(dir) => move(i, dir)} onRemove={() => toggleWidget(id)} onOpenInvestigation={(d) => nav(`/investigations/${d.id}`)} />;
          })}
        </div>
      )}
      <p className="tiny muted rep-note">Reporting ratios come from spontaneous reports and flag patterns worth reviewing; they do not show that a medicine causes a reaction. Estimated costs are indicative.</p>

      {downloading && <ReportDownloadDialog def={def} widgetsById={widgetsById} results={result?.results} onClose={() => setDownloading(false)} />}
      {saving && (
        <SaveModal initial={saving} canOverwrite={def.source === 'saved' && def.canEdit} busy={busy} onClose={() => setSaving(null)} onSave={doSave} />
      )}
    </div>
  );
}

function SaveModal({ initial, canOverwrite, busy, onClose, onSave }) {
  const [v, setV] = useState(initial);
  const valid = v.name.trim().length >= 2;
  return (
    <Modal title="Save report" onClose={onClose} footer={(
      <>
        {canOverwrite && <Button onClick={() => onSave({ ...v, asNew: true })} disabled={!valid || busy}>Save as new</Button>}
        <Button variant="primary" icon={Save} busy={busy} disabled={!valid} onClick={() => onSave(v)}>{canOverwrite ? 'Save changes' : 'Save'}</Button>
      </>
    )}>
      <div className="stack">
        <Field label="Name"><input className="input" value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Description" hint="Optional. Who it is for and what it answers."><textarea className="input" rows={2} maxLength={300} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <label className="rep-check"><input type="checkbox" checked={v.shared} onChange={(e) => setV({ ...v, shared: e.target.checked })} />Share with my organisation</label>
        <p className="tiny muted">Sharing shares the layout and filters, never the figures: each person sees only the investigations their own role allows, and charts their role does not include stay locked for them.</p>
      </div>
    </Modal>
  );
}

import React, { useMemo, useState } from 'react';
import { Download, Lock, FileText, Sheet, FileJson, FileSpreadsheet, ScrollText, ShieldCheck } from 'lucide-react';
import { api } from '../api.js';
import { Modal, Button, Field, useAction } from './ui.jsx';
import '../downloads.css';

/* Remember the last choices per kind of download, so a weekly pack is one click. */
const remember = (key, fallback) => { try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return fallback; } };
const keep = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };

function Formats({ value, onChange, options }) {
  return (
    <div className="dl-formats" role="radiogroup" aria-label="Format">
      {options.map(({ key, label, hint, icon: I }) => (
        <button key={key} type="button" role="radio" aria-checked={value === key} className={`dl-format ${value === key ? 'on' : ''}`} onClick={() => onChange(key)}>
          <I size={18} /><span><b>{label}</b><small>{hint}</small></span>
        </button>
      ))}
    </div>
  );
}
const Check = ({ checked, onChange, disabled, children, hint }) => (
  <label className={`dl-check ${disabled ? 'is-off' : ''}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span>{children}{hint && <small>{hint}</small>}</span>
  </label>
);
const Seg = ({ value, onChange, options, label }) => (
  <div className="dl-seg" role="radiogroup" aria-label={label}>
    {options.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}
  </div>
);
const Always = ({ children }) => <p className="dl-always"><ShieldCheck size={15} /><span>{children}</span></p>;

/* ─── Reports page ─────────────────────────────────────────────────────────── */
const REPORT_FORMATS = [
  { key: 'pdf', label: 'PDF', hint: 'Charts and tables, ready to circulate', icon: FileText },
  { key: 'xlsx', label: 'Excel', hint: 'A sheet per section, numbers stay numbers', icon: FileSpreadsheet },
  { key: 'csv', label: 'CSV', hint: 'One file, a block per section', icon: Sheet },
  { key: 'json', label: 'JSON', hint: 'For other tools, with a content hash', icon: FileJson },
];

export function ReportDownloadDialog({ def, widgetsById, results, onClose }) {
  const KEY = 'prag.download.report';
  const saved = remember(KEY, { format: 'pdf', descriptions: true, notes: true, charts: true, tables: true, orientation: 'portrait' });
  const lockedIds = useMemo(() => new Set(def.widgets.filter((id) => widgetsById.get(id)?.available === false || results?.[id]?.locked)), [def.widgets, widgetsById, results]);
  const [v, setV] = useState({ ...saved, name: def.name, widgets: def.widgets.filter((id) => !lockedIds.has(id)) });
  const [run, busy] = useAction();
  const set = (patch) => setV((x) => ({ ...x, ...patch }));
  const toggle = (id, on) => set({ widgets: on ? def.widgets.filter((w) => w === id || v.widgets.includes(w)) : v.widgets.filter((w) => w !== id) });
  const pdf = v.format === 'pdf';
  const valid = v.widgets.length > 0 && v.name.trim().length >= 2 && (!pdf || v.charts || v.tables);

  const go = () => run(async () => {
    const include = ['descriptions', 'notes', ...(pdf ? ['charts', 'tables'] : [])].filter((k) => v[k]);
    const q = new URLSearchParams({ format: v.format, widgets: v.widgets.join(','), filters: JSON.stringify(def.filters || {}), name: v.name.trim(), include: include.join(','), orientation: v.orientation });
    await api.download(`/reports/export?${q}`);
    keep(KEY, { format: v.format, descriptions: v.descriptions, notes: v.notes, charts: v.charts, tables: v.tables, orientation: v.orientation });
    onClose();
  }, 'Download started');

  return (
    <Modal title="Download report" size="lg" onClose={onClose} footer={(
      <><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={Download} busy={busy} disabled={!valid} onClick={go}>Download {REPORT_FORMATS.find((f) => f.key === v.format).label}</Button></>
    )}>
      <div className="stack">
        <Formats value={v.format} onChange={(format) => set({ format })} options={REPORT_FORMATS} />
        <div className="dl-cols">
          <div>
            <div className="dl-head"><span className="label">Sections, in report order</span>
              <span className="dl-links"><button type="button" onClick={() => set({ widgets: def.widgets.filter((id) => !lockedIds.has(id)) })}>All</button><button type="button" onClick={() => set({ widgets: [] })}>None</button></span>
            </div>
            <div className="dl-list">
              {def.widgets.map((id) => {
                const w = widgetsById.get(id);
                if (!w) return null;
                const locked = lockedIds.has(id);
                return <Check key={id} checked={!locked && v.widgets.includes(id)} disabled={locked} onChange={(on) => toggle(id, on)} hint={locked ? 'Not available for your role' : null}>{locked && <Lock size={12} />} {w.title}</Check>;
              })}
            </div>
            {!v.widgets.length && <p className="tiny" style={{ color: 'var(--danger)' }}>Choose at least one section.</p>}
          </div>
          <div className="stack-sm">
            <span className="label">Include</span>
            <Check checked={v.descriptions} onChange={(descriptions) => set({ descriptions })}>What each section shows</Check>
            <Check checked={v.notes} onChange={(notes) => set({ notes })}>How each figure is calculated</Check>
            {pdf && <>
              <Check checked={v.charts} onChange={(charts) => set({ charts })} hint="Forest plot, bars and headline tiles">Charts</Check>
              <Check checked={v.tables} onChange={(tables) => set({ tables })} hint="Sections without a chart always keep their table">Tables</Check>
              {!v.charts && !v.tables && <p className="tiny" style={{ color: 'var(--danger)' }}>Keep charts, tables or both.</p>}
              <div className="row" style={{ marginTop: 6 }}><span className="small muted">Page</span><Seg label="Page orientation" value={v.orientation} onChange={(orientation) => set({ orientation })} options={[['portrait', 'Portrait'], ['landscape', 'Landscape']]} /></div>
            </>}
            <Field label="File name"><input className="input" value={v.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></Field>
          </div>
        </div>
        <Always>Always included: the period and filters, who it was prepared for, and the screening caveat. Figures are calculated within your own permissions, and the download is recorded in the activity log with a SHA-256 fingerprint of the file.</Always>
      </div>
    </Modal>
  );
}

/* ─── Investigation brief ──────────────────────────────────────────────────── */
const BRIEF_FORMATS = [
  { key: 'pdf', label: 'Brief (PDF)', hint: 'For circulation and filing', icon: FileText },
  { key: 'docx', label: 'Brief (Word)', hint: 'Editable copy', icon: FileText },
  { key: 'json', label: 'Complete record', hint: 'Everything, with a record hash', icon: ScrollText },
];
const BRIEF_PARTS = [
  ['figures', 'Key figures and how they were calculated'],
  ['quality', 'Data quality notes'],
  ['coverage', 'Sources searched'],
  ['evidence', 'Evidence (supporting, contradicting and inconclusive)'],
  ['setAside', 'Sources set aside, with reasons'],
  ['removed', 'Statements removed by the fact-checker'],
  ['reviews', 'Review history'],
];

export function BriefDownloadDialog({ inv, version, onClose }) {
  const KEY = 'prag.download.brief';
  const saved = remember(KEY, { format: 'pdf', parts: BRIEF_PARTS.map(([k]) => k), evidence: 'full' });
  const [v, setV] = useState(saved);
  const [run, busy] = useAction();
  const set = (patch) => setV((x) => ({ ...x, ...patch }));
  const record = v.format === 'json';
  const ver = version || inv.current_brief_version;
  const go = () => run(async () => {
    const q = new URLSearchParams({ format: v.format, version: String(ver) });
    if (!record) { q.set('sections', v.parts.join(',')); q.set('evidence', v.evidence); }
    await api.download(`/investigations/${inv.id}/export?${q}`);
    keep(KEY, v);
    onClose();
  }, 'Download started');
  return (
    <Modal title={`Download ${inv.ref} · version ${ver}`} size="lg" onClose={onClose} footer={(
      <><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={Download} busy={busy} onClick={go}>Download</Button></>
    )}>
      <div className="stack">
        <Formats value={v.format} onChange={(format) => set({ format })} options={BRIEF_FORMATS} />
        {record ? (
          <Always>The complete record always contains everything: plan, run steps, every source and passage with its fingerprint, figures, all brief versions, review history and activity. It carries a hash of its own content.</Always>
        ) : (
          <>
            <div>
              <div className="dl-head"><span className="label">Optional parts</span>
                <span className="dl-links"><button type="button" onClick={() => set({ parts: BRIEF_PARTS.map(([k]) => k) })}>All</button><button type="button" onClick={() => set({ parts: [] })}>None</button></span>
              </div>
              <div className="dl-list">
                {BRIEF_PARTS.map(([k, label]) => <Check key={k} checked={v.parts.includes(k)} onChange={(on) => set({ parts: on ? BRIEF_PARTS.map(([x]) => x).filter((x) => x === k || v.parts.includes(x)) : v.parts.filter((x) => x !== k) })}>{label}</Check>)}
              </div>
              {v.parts.includes('evidence') && (
                <div className="row" style={{ marginTop: 10 }}><span className="small muted">Evidence detail</span>
                  <Seg label="Evidence detail" value={v.evidence} onChange={(evidence) => set({ evidence })} options={[['full', 'With quoted passages'], ['list', 'Sources only']]} /></div>
              )}
            </div>
            <Always>Always included: status and approval, the disclaimer, question and scope, assessment, every finding with its citations, the statement-checking summary, and the method with the run fingerprint. Evidence is all or nothing, so contradicting evidence can never be dropped on its own. Anything you leave out is named on the first page.</Always>
          </>
        )}
      </div>
    </Modal>
  );
}

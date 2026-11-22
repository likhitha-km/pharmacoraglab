import React, { useState } from 'react';
import { Upload, FileSpreadsheet, FileText, Archive, Eye } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useLoad, Card, Empty, Loading, Badge, Button, Modal, Field, Alert, Tabs, Drawer, Confirm, useAction, fmtDate } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

function DatasetUpload({ onClose, onDone }) {
  const [step, setStep] = useState(1);
  const [pv, setPv] = useState(null);
  const [mapping, setMapping] = useState({});
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [result, setResult] = useState(null);
  const [run, busy] = useAction();
  const choose = (file) => run(async () => {
    const fd = new FormData(); fd.append('file', file);
    const r = await api.upload('/data/datasets/preview', fd);
    setPv(r); setMapping(r.suggested); setName(file.name.replace(/\.(csv|xlsx|txt)$/i, '')); setStep(2);
  });
  const save = () => run(async () => {
    const r = await api.post('/data/datasets', { token: pv.token, name, description: desc, mapping: Object.fromEntries(Object.entries(mapping).filter(([, v]) => v)) });
    setResult(r.quality); setStep(3); onDone();
  });
  return (
    <Modal size="lg" title={step === 3 ? 'Upload complete' : 'Upload case data'} onClose={onClose} footer={step === 2 ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!mapping.drug || !mapping.reaction || name.length < 2} onClick={save}>Check and import {pv.rowCount.toLocaleString()} rows</Button></> : step === 3 ? <Button variant="primary" onClick={onClose}>Done</Button> : null}>
      {step === 1 && (
        <div className="stack">
          <p className="muted">Upload a CSV or Excel file of adverse event cases exported from your safety system. One row per medicine–reaction. Personal details in descriptions are hidden automatically, case numbers are replaced by private codes, and descriptions are stored encrypted.</p>
          <label className="card card-pad" style={{ borderStyle: 'dashed', textAlign: 'center', cursor: 'pointer' }}>
            {busy ? <span className="spinner" /> : <FileSpreadsheet size={28} className="muted" />}
            <div style={{ fontWeight: 600, marginTop: 6 }}>Choose a file</div><div className="small muted">.csv or .xlsx, up to 15 MB / 50,000 rows</div>
            <input type="file" accept=".csv,.xlsx,.txt" className="sr-only" onChange={(e) => e.target.files[0] && choose(e.target.files[0])} />
          </label>
        </div>
      )}
      {step === 2 && pv && (
        <div className="stack">
          <div className="grid grid-2">
            <Field label="Dataset name" hint="Uploading again with the same name creates a new version."><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Description (optional)"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
          </div>
          <div><h4 style={{ marginBottom: 8 }}>Match your columns</h4>
            <div className="grid grid-2">{Object.entries(pv.fields).map(([k, f]) => (
              <Field key={k} label={`${f.label}${f.required ? ' *' : ''}`}><select className="select" value={mapping[k] || ''} onChange={(e) => setMapping({ ...mapping, [k]: e.target.value })}><option value="">— Not in this file —</option>{pv.headers.map((h) => <option key={h} value={h}>{h}</option>)}</select></Field>
            ))}</div>
          </div>
          <div><h4 style={{ marginBottom: 8 }}>First rows ({pv.rowCount.toLocaleString()} in total)</h4>
            <div className="table-wrap card"><table className="table"><thead><tr>{pv.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{pv.sample.map((r, i) => <tr key={i}>{pv.headers.map((h) => <td key={h} className="small">{r[h]}</td>)}</tr>)}</tbody></table></div>
          </div>
        </div>
      )}
      {step === 3 && result && (
        <div className="stack">
          <Alert tone={result.rejected ? 'warn' : 'ok'}>{result.accepted.toLocaleString()} of {result.rows.toLocaleString()} rows imported.{result.rejected ? ` ${result.rejected} rows were skipped.` : ''}</Alert>
          <QualityReport q={result} />
        </div>
      )}
    </Modal>
  );
}

function QualityReport({ q }) {
  return (
    <div className="stack">
      <div className="row-wrap">
        <Badge tone="accent">{q.medicines} medicines</Badge>
        {q.duplicates > 0 && <Badge tone="warn">{q.duplicates} possible duplicates</Badge>}
        {q.personalInfoHidden > 0 && <Badge>Personal details hidden in {q.personalInfoHidden} descriptions</Badge>}
        {q.dateRange && <Badge tone="outline">{q.dateRange.from} to {q.dateRange.to}</Badge>}
      </div>
      {Object.keys(q.missingPct || {}).length > 0 && (
        <div><h4 style={{ marginBottom: 6 }}>Missing information</h4>
          <div className="bar-list">{Object.entries(q.missingPct).map(([k, v]) => (
            <div key={k} className="bar-item"><span>{k}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${v}%`, background: v > 30 ? 'var(--warn)' : 'var(--accent)' }} /></div><span className="small" style={{ textAlign: 'right' }}>{v}% empty</span></div>
          ))}</div></div>
      )}
      {q.unmapped?.length > 0 && <p className="small muted">Not provided: {q.unmapped.join(', ')}.</p>}
      {q.rejectedRows?.length > 0 && <details><summary className="small" style={{ cursor: 'pointer' }}>Skipped rows</summary><ul className="small">{q.rejectedRows.map((r, i) => <li key={i}>Row {r.row}: {r.reason}</li>)}</ul></details>}
    </div>
  );
}

function DatasetDrawer({ id, onClose }) {
  const { data } = useLoad(`/data/datasets/${id}`);
  const [narr, setNarr] = useState({});
  const show = (rid) => api.get(`/data/datasets/${id}/records/${rid}/narrative`).then((r) => setNarr((n) => ({ ...n, [rid]: r.narrative })));
  return (
    <Drawer title={data?.name || 'Dataset'} subtitle={data ? `Version ${data.version} · ${data.file_name}` : ''} onClose={onClose}>
      {!data ? <Loading /> : (
        <div className="stack">
          <QualityReport q={data.quality} />
          {data.topPairs?.length > 0 && <div><h4 style={{ marginBottom: 6 }}>Most frequent medicine–reaction pairs</h4>{data.topPairs.map((p, i) => <div key={i} className="spread small"><span>{p.drug_norm} — {p.reaction_norm}</span><b>{p.n}</b></div>)}</div>}
          <div><h4 style={{ marginBottom: 6 }}>First records</h4>
            <div className="stack-sm">{data.rows.slice(0, 40).map((r) => (
              <div key={r.id} className="card" style={{ padding: 10 }}>
                <div className="spread small"><b>{r.drug} → {r.reaction}</b>{r.serious && <Badge tone="warn">Serious</Badge>}</div>
                <div className="tiny muted">{[r.age != null ? `${r.age} y` : null, r.sex, r.country, r.report_date ? String(r.report_date).slice(0, 10) : null, r.outcome].filter(Boolean).join(' · ')}</div>
                {r.flags?.length > 0 && <div className="row-wrap" style={{ marginTop: 4 }}>{r.flags.map((f) => <Badge key={f} tone="warn">{f}</Badge>)}</div>}
                {r.hasNarrative && (narr[r.id] ? <p className="small" style={{ marginTop: 6 }}>{narr[r.id]}</p> : <button className="btn btn-sm btn-ghost" style={{ marginTop: 4 }} onClick={() => show(r.id)}><Eye size={13} />Show case description (logged)</button>)}
              </div>
            ))}</div></div>
        </div>
      )}
    </Drawer>
  );
}

function DocumentUpload({ onClose, onDone }) {
  const [f, setF] = useState({ title: '', kind: 'regulatory', jurisdiction: 'India', date: '' });
  const [file, setFile] = useState(null);
  const [run, busy] = useAction();
  const save = () => run(async () => {
    const fd = new FormData(); fd.append('file', file); Object.entries(f).forEach(([k, v]) => v && fd.append(k, v));
    const r = await api.upload('/data/documents', fd);
    onDone(); onClose();
    return r;
  }, 'Document added to your library');
  return (
    <Modal title="Add a document" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!file || f.title.length < 3} onClick={save}>Add to library</Button></>}>
      <div className="stack">
        <p className="small muted">Add regulatory notices, internal assessments or articles. They become searchable and can be cited in your investigations. They are visible only to your organisation. Personal details are hidden automatically.</p>
        <Field label="File" hint="PDF or text"><input type="file" accept=".pdf,.txt,.md" onChange={(e) => { const x = e.target.files[0]; setFile(x); if (x && !f.title) setF({ ...f, title: x.name.replace(/\.\w+$/, '') }); }} /></Field>
        <Field label="Title"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <div className="grid grid-3">
          <Field label="Type"><select className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="regulatory">Regulatory notice</option><option value="assessment">Internal assessment</option><option value="literature">Literature</option><option value="label">Product information</option><option value="other">Other</option></select></Field>
          <Field label="Jurisdiction"><input className="input" value={f.jurisdiction} onChange={(e) => setF({ ...f, jurisdiction: e.target.value })} /></Field>
          <Field label="Date"><input type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

export default function DataPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState('cases');
  const ds = useLoad('/data/datasets');
  const docs = useLoad('/data/documents');
  const [modal, setModal] = useState(null);
  const [open, setOpen] = useState(null);
  const [archive, setArchive] = useState(null);
  return (
    <div className="content">
      <div className="page-head">
        <div><RevealHeading as="h1" text="Your data" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Case datasets and documents private to your organisation. They are included automatically in matching investigations.</p></div>
        {can('data.upload') && <div className="row"><Button icon={FileText} onClick={() => setModal('doc')}>Add document</Button><Button variant="primary" icon={Upload} onClick={() => setModal('cases')}>Upload case data</Button></div>}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'cases', label: 'Case datasets', count: ds.data?.length }, { key: 'docs', label: 'Documents', count: docs.data?.length }]} />
      {tab === 'cases' && (ds.loading && !ds.data ? <Loading /> : !ds.data?.length ? <Card><Empty icon={FileSpreadsheet} title="No case data yet" art="empty-data">Upload a spreadsheet exported from your safety system to analyse your own cases alongside public data.</Empty></Card> : (
        <Card pad={false}><div className="table-wrap"><table className="table">
          <thead><tr><th>Dataset</th><th className="num">Cases</th><th>Quality</th><th>Status</th><th>Uploaded</th><th></th></tr></thead>
          <tbody>{ds.data.map((d) => (
            <tr key={d.id} className="clickable" onClick={() => setOpen(d.id)}>
              <td><b>{d.name}</b> <span className="tiny muted">v{d.version}</span><div className="tiny muted">{d.file_name}</div></td>
              <td className="num">{d.accepted_count.toLocaleString()}<div className="tiny muted">of {d.row_count.toLocaleString()} rows</div></td>
              <td>{d.quality?.duplicates > 0 ? <Badge tone="warn">{d.quality.duplicates} possible duplicates</Badge> : <Badge tone="ok">No duplicates found</Badge>}</td>
              <td><Badge tone={d.status === 'active' ? 'ok' : ''}>{d.status === 'active' ? 'In use' : d.status === 'superseded' ? 'Replaced by newer version' : d.status === 'archived' ? 'Archived' : 'Importing'}</Badge></td>
              <td className="small muted">{fmtDate(d.created_at)} · {d.uploaded_by}</td>
              <td onClick={(e) => e.stopPropagation()}>{can('data.manage') && d.status === 'active' && <Button size="sm" variant="ghost" icon={Archive} aria-label="Archive" onClick={() => setArchive({ type: 'dataset', id: d.id, name: d.name })} />}</td>
            </tr>
          ))}</tbody>
        </table></div></Card>
      ))}
      {tab === 'docs' && (docs.loading && !docs.data ? <Loading /> : !docs.data?.length ? <Card><Empty icon={FileText} title="No documents yet">Add regulatory notices or internal assessments so they can be found and cited.</Empty></Card> : (
        <Card pad={false}><div className="table-wrap"><table className="table">
          <thead><tr><th>Document</th><th>Type</th><th>Jurisdiction</th><th>Added</th><th></th></tr></thead>
          <tbody>{docs.data.map((d) => (
            <tr key={d.id}><td><a href={`/library?doc=${d.id}`}><b>{d.title}</b></a><div className="tiny muted">{d.metadata?.fileName} · {d.passages} passages{d.metadata?.personalInfoHidden?.length ? ' · personal details hidden' : ''}</div></td>
              <td className="small">{d.source_name}</td><td className="small">{d.jurisdiction || '—'}</td><td className="small muted">{fmtDate(d.retrieved_at)} · {d.uploaded_by}</td>
              <td>{can('data.manage') && <Button size="sm" variant="ghost" icon={Archive} aria-label="Remove" onClick={() => setArchive({ type: 'document', id: d.id, name: d.title })} />}</td></tr>
          ))}</tbody>
        </table></div></Card>
      ))}
      {modal === 'cases' && <DatasetUpload onClose={() => setModal(null)} onDone={ds.reload} />}
      {modal === 'doc' && <DocumentUpload onClose={() => setModal(null)} onDone={docs.reload} />}
      {open && <DatasetDrawer id={open} onClose={() => setOpen(null)} />}
      {archive && <Confirm title={`Archive “${archive.name}”?`} confirmLabel="Archive" tone="danger" onClose={() => setArchive(null)} onConfirm={async () => { await api.del(`/data/${archive.type === 'dataset' ? 'datasets' : 'documents'}/${archive.id}`); ds.reload(); docs.reload(); }}>It will no longer be used in new investigations. Past investigations keep their record of it.</Confirm>}
    </div>
  );
}

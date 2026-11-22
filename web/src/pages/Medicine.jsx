import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { Search, PlusCircle, ExternalLink, Landmark, AlertTriangle, Ban, BarChart3, BookOpen, FolderOpen, ListOrdered } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { useLoad, Card, Loading, ErrorState, Alert, Badge, Empty, num } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';
import { Prose } from '../components/readable.jsx';

export default function Medicine() {
  const { name } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [q, setQ] = useState(name || '');
  const { data, error, loading, reload } = useLoad(name ? `/medicines/${encodeURIComponent(name)}` : null, [name]);
  const header = (
    <div className="page-head">
      <div><RevealHeading as="h1" text={data?.medicine?.name || 'Medicine overview'} /><p data-reveal="fade" style={{ '--d': '220ms' }}>{data ? `Reported reactions, label warnings, regulatory history and literature at a glance.` : 'Look up any medicine by brand or generic name.'}</p></div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/medicines/${encodeURIComponent(q.trim())}`); }}>
        <div className="search" style={{ width: 280 }}><Search size={16} /><input placeholder="e.g. Dolo, metformin, Tegretol" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </form>
    </div>
  );
  if (!name) return <div className="content">{header}<Card><Empty title="Search for a medicine">Indian brand names are recognised too.</Empty></Card></div>;
  if (error) return <div className="content">{header}<ErrorState error={error} onRetry={reload} /></div>;
  if (loading || !data) return <div className="content">{header}<Loading lines={8} /></div>;
  const r = data.reports;
  return (
    <div className="content">
      {header}
      <div className="row-wrap" style={{ marginBottom: 14 }}>
        {data.medicine.mention.toLowerCase() !== data.medicine.name.toLowerCase() && <Badge tone="accent">“{data.medicine.mention}” → {data.medicine.name}</Badge>}
        {!data.medicine.resolved && <Badge tone="warn">Not recognised in the drug dictionaries — results use the name as written</Badge>}
        {can('investigation.create') && <Link className="btn btn-primary btn-sm" to={`/investigations/new?q=${encodeURIComponent(`What are the main reported safety concerns for ${data.medicine.name}?`)}`}><PlusCircle size={14} />Investigate a concern</Link>}
      </div>
      {data.sources.some((s) => s.status === 'unavailable') && <div style={{ marginBottom: 14 }}><Alert tone="warn">Some sources could not be reached; parts of this overview are missing.</Alert></div>}
      {r && (
        <div className="grid grid-4" style={{ marginBottom: 16 }}>
          <div className="card stat"><div className="label">Reports in the FDA database</div><div className="value">{num(r.total)}</div><div className="sub">Updated {r.databaseUpdated || '—'}</div></div>
          <div className="card stat"><div className="label">Classed as serious</div><div className="value">{num(r.serious)}</div><div className="sub">{r.total ? `${Math.round((r.serious / r.total) * 100)}% of reports` : ''}</div></div>
          <div className="card stat"><div className="label">With a fatal outcome</div><div className="value">{num(r.deaths)}</div><div className="sub">Not necessarily caused by the medicine</div></div>
          <div className="card stat"><div className="label">Published safety articles</div><div className="value">{num(data.literature?.hitCount)}</div><div className="sub">PubMed</div></div>
        </div>
      )}
      <div className="split">
        <div className="stack stack-lg">
          {data.label?.boxedWarning && <Alert tone="danger" title="Boxed warning (US label)"><Prose text={data.label.boxedWarning} max={520} drop="(boxed )?warnings?" />{data.label.url && <a className="alert-link" href={data.label.url} target="_blank" rel="noreferrer">Read the full label</a>}</Alert>}
          {r?.topReactions?.length > 0 && (
            <Card icon={ListOrdered} title="Most reported reactions">
              <div className="bar-list">{r.topReactions.map((t) => (
                <div key={t.key} className="bar-item"><span className="truncate">{t.label}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${(t.count / r.topReactions[0].count) * 100}%` }} /></div><span className="small" style={{ textAlign: 'right' }}>{t.display}</span></div>
              ))}</div>
              <p className="tiny muted" style={{ marginTop: 8 }}>How often a reaction is reported depends on many things besides the medicine, including publicity and how long it has been on the market.</p>
            </Card>
          )}
          {r?.byYear?.length > 0 && (
            <Card icon={BarChart3} title="Reports per year">
              <div style={{ height: 220 }}><ResponsiveContainer><BarChart data={r.byYear}><CartesianGrid stroke="var(--border)" vertical={false} /><XAxis dataKey="year" tick={{ fontSize: 11, fill: 'var(--text-3)' }} /><YAxis tick={{ fontSize: 11, fill: 'var(--text-3)' }} /><Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} /><Bar dataKey="count" name="Reports" fill="var(--accent)" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div>
            </Card>
          )}
        </div>
        <div className="stack stack-lg">
          <Card icon={Landmark} title="India regulatory history">
            {!data.regulatory.length ? <p className="small muted">No recorded CDSCO / PvPI actions for this medicine.</p> : (
              <div className="stack">{data.regulatory.map((a) => (
                <div key={a.id}><div className="row-wrap"><Badge tone="official">{a.action}</Badge><span className="tiny muted">{a.date || 'Date not stated'}</span></div><div style={{ fontWeight: 600, marginTop: 4 }}>{a.title}</div><p className="small muted">{a.text}</p><a className="tiny" href={a.url} target="_blank" rel="noreferrer">Check the official notice <ExternalLink size={11} /></a></div>
              ))}</div>
            )}
          </Card>
          {data.label?.contraindications && <Card icon={Ban} title="Contraindications (US label)"><Prose text={data.label.contraindications} max={700} drop="contraindications" className="prose small" /></Card>}
          {data.label === null && <Card><div className="row small"><AlertTriangle size={15} className="muted" />No US product label exists for this medicine; it may not be approved in the US.</div></Card>}
          {data.literature?.recent?.length > 0 && (
            <Card icon={BookOpen} title="Recent safety literature">
              <div className="stack-sm">{data.literature.recent.map((l, i) => <a key={i} href={l.url} target="_blank" rel="noreferrer" className="small" style={{ display: 'block' }}>{l.title}<div className="tiny muted">{l.design} · {l.year}</div></a>)}</div>
            </Card>
          )}
          {data.investigations?.length > 0 && <Card icon={FolderOpen} title="Your investigations">{data.investigations.map((i) => <Link key={i.id} to={`/investigations/${i.id}`} className="small" style={{ display: 'block', marginBottom: 4 }}>{i.ref} · {i.title}</Link>)}</Card>}
        </div>
      </div>
    </div>
  );
}

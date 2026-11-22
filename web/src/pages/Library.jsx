import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, ExternalLink, Lock } from 'lucide-react';
import { useLoad, Card, Empty, Loading, ErrorState, Badge, Drawer, fmtDate } from '../components/ui.jsx';
import { KIND } from './investigation/shared.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';
import { readable } from '../components/readable.jsx';

function DocDrawer({ id, onClose }) {
  const { data, loading } = useLoad(`/data/library/${id}`);
  return (
    <Drawer title={data?.title || 'Loading…'} subtitle={data?.source_name} onClose={onClose}>
      {loading || !data ? <Loading /> : (
        <div className="stack">
          <div className="row-wrap"><Badge tone="outline">{KIND[data.source_kind]?.label || data.source_kind}</Badge>{data.private && <Badge tone="accent"><Lock size={11} />Your organisation only</Badge>}{data.study_type && <Badge>{data.study_type}</Badge>}</div>
          <dl className="kv">
            {data.published_at && <><dt>Published</dt><dd>{data.published_at}</dd></>}
            {data.jurisdiction && <><dt>Jurisdiction</dt><dd>{data.jurisdiction}</dd></>}
            {data.license && <><dt>Use terms</dt><dd>{data.license}</dd></>}
            {data.metadata?.journal && <><dt>Journal</dt><dd>{data.metadata.journal}</dd></>}
            <dt>Added</dt><dd>{fmtDate(data.retrieved_at)}</dd>
            <dt>Fingerprint</dt><dd className="mono">{data.content_hash.slice(0, 16)}</dd>
          </dl>
          <div className="passage" style={{ fontSize: 14.5 }}>{readable(data.content.slice(0, 20000))}{data.content.length > 20000 ? '…' : ''}</div>
          {data.url && <a className="btn" href={data.url} target="_blank" rel="noreferrer"><ExternalLink size={15} />Open the original</a>}
        </div>
      )}
    </Drawer>
  );
}

export default function LibraryPage() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || '');
  const kind = sp.get('kind') || '';
  const term = sp.get('q') || '';
  const list = useLoad(`/data/library?${new URLSearchParams({ ...(term ? { q: term } : {}), ...(kind ? { kind } : {}) })}`, [sp.toString()]);
  const set = (k, v) => setSp((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; });
  return (
    <div className="content">
      <div className="page-head"><div><RevealHeading as="h1" text="Evidence library" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Every study, label section and regulatory action gathered by your investigations, plus your organisation’s own documents. Search by meaning, not just exact words.</p></div></div>
      <div className="row-wrap" style={{ marginBottom: 14 }}>
        <form className="search" style={{ maxWidth: 420 }} onSubmit={(e) => { e.preventDefault(); set('q', q); }}><Search size={16} /><input placeholder="e.g. liver failure in children after painkillers" value={q} onChange={(e) => setQ(e.target.value)} /></form>
        {[['', 'All'], ['literature', 'Studies'], ['label', 'Labels'], ['regulatory', 'Regulatory'], ['organisation', 'Your documents']].map(([k, l]) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => set('kind', k)}>{l}</button>)}
      </div>
      {list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : list.loading && !list.data ? <Loading lines={8} /> : !list.data.length ? (
        <Card><Empty title={term ? 'Nothing found' : 'The library is empty'}>{term ? 'Try different words.' : 'Sources are added as investigations run, and when you upload documents.'}</Empty></Card>
      ) : (
        <div className="stack">{list.data.map((d) => {
          const K = KIND[d.source_kind] || KIND.literature;
          return (
            <button key={d.id} className="card card-pad" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => set('doc', d.id)}>
              <div className="row-wrap" style={{ marginBottom: 4 }}><Badge tone="outline"><K.icon size={12} />{K.label}</Badge>{d.private && <Badge tone="accent"><Lock size={11} />Private</Badge>}<span className="tiny muted">{d.source_name}{d.published_at ? ` · ${String(d.published_at).slice(0, 10)}` : ''}</span></div>
              <div style={{ fontWeight: 600 }}>{d.title}</div>
              {d.passage && <div className="small lib-passage">{d.section ? `${d.section}: ` : ''}{readable(d.passage)}</div>}
            </button>
          );
        })}</div>
      )}
      {sp.get('doc') && <DocDrawer id={sp.get('doc')} onClose={() => set('doc', '')} />}
    </div>
  );
}

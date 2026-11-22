import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLoad, Card, Loading, ErrorState, StatusBadge, Badge, Button, Empty } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

export default function Compare() {
  const [sp, setSp] = useSearchParams();
  const ids = (sp.get('ids') || '').split(',').filter(Boolean);
  const list = useLoad(ids.length < 2 ? '/investigations' : null);
  const cmp = useLoad(ids.length >= 2 ? `/investigations/compare?ids=${ids.join(',')}` : null, [sp.toString()]);
  const [pick, setPick] = useState('');
  if (ids.length < 2) {
    return (
      <div className="content" style={{ maxWidth: 720 }}>
        <RevealHeading as="h1" text="Compare investigations" />
        <p className="muted" style={{ margin: '6px 0 16px' }}>Choose another investigation to compare side by side.</p>
        <Card>
          <div className="row"><select className="select" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose…</option>{(list.data || []).filter((i) => !ids.includes(i.id)).map((i) => <option key={i.id} value={i.id}>{i.ref} — {i.title}</option>)}</select>
            <Button variant="primary" disabled={!pick} onClick={() => setSp({ ids: [...ids, pick].join(',') })}>Compare</Button></div>
        </Card>
      </div>
    );
  }
  if (cmp.error) return <div className="content"><ErrorState error={cmp.error} /></div>;
  if (!cmp.data) return <div className="content"><Loading /></div>;
  const keys = [...new Set(cmp.data.flatMap((x) => x.metrics.map((m) => m.key)))];
  const labelFor = (k) => cmp.data.flatMap((x) => x.metrics).find((m) => m.key === k)?.label;
  return (
    <div className="content">
      <div className="page-head"><div><RevealHeading as="h1" text="Comparison" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Same calculations, side by side. Figures are only comparable when periods and filters match.</p></div></div>
      <Card pad={false}>
        <div className="table-wrap"><table className="table">
          <thead><tr><th></th>{cmp.data.map((x) => <th key={x.id} style={{ minWidth: 220 }}><Link to={`/investigations/${x.id}`}>{x.ref}</Link><div style={{ fontWeight: 500, color: 'var(--text)', whiteSpace: 'normal' }}>{x.title}</div></th>)}</tr></thead>
          <tbody>
            <tr><td className="small muted">Scope</td>{cmp.data.map((x) => <td key={x.id} className="small">{x.scope}</td>)}</tr>
            <tr><td className="small muted">Status</td>{cmp.data.map((x) => <td key={x.id}><StatusBadge status={x.status} /></td>)}</tr>
            <tr><td className="small muted">Assessment</td>{cmp.data.map((x) => <td key={x.id} className="small"><b>{x.assessment?.label || '—'}</b></td>)}</tr>
            <tr><td className="small muted">Evidence</td>{cmp.data.map((x) => <td key={x.id}><div className="row-wrap"><Badge tone="support">{x.evidence.supporting || 0} supporting</Badge><Badge tone="contra">{x.evidence.contradicting || 0} contradicting</Badge><Badge>{x.evidence.inconclusive || 0} inconclusive</Badge></div></td>)}</tr>
            <tr><td className="small muted">Suggested priority</td>{cmp.data.map((x) => <td key={x.id} className="small">{x.attention?.level || '—'}</td>)}</tr>
            {keys.map((k) => <tr key={k}><td className="small muted">{labelFor(k)}</td>{cmp.data.map((x) => <td key={x.id} className="small">{x.metrics.find((m) => m.key === k)?.display || '—'}</td>)}</tr>)}
          </tbody>
        </table></div>
      </Card>
      {cmp.data.length < 3 && <div style={{ marginTop: 12 }}><Button onClick={() => setSp({ ids: ids.slice(0, 1).join(',') })}>Change comparison</Button></div>}
      {!keys.length && <Empty title="No figures yet">Run the investigations to compare their figures.</Empty>}
    </div>
  );
}

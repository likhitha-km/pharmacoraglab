import React from 'react';
import { useLoad, Card, Loading } from '../../components/ui.jsx';

export default function Usage() {
  const { data, loading } = useLoad('/org/usage');
  if (loading || !data) return <div className="content"><Loading /></div>;
  const t = data.totals;
  return (
    <div className="content" style={{ maxWidth: 900 }}>
      <div className="page-head"><div><h1>Usage</h1><p>How much your organisation is using PharmacoRAG.</p></div></div>
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <div className="card stat"><div className="label">Investigations</div><div className="value">{t.investigations}</div></div>
        <div className="card stat"><div className="label">Active members</div><div className="value">{t.members}</div></div>
        <div className="card stat"><div className="label">Uploaded cases</div><div className="value">{t.cases.toLocaleString()}</div></div>
        <div className="card stat"><div className="label">Documents</div><div className="value">{t.documents}</div></div>
      </div>
      <Card title="By month" pad={false}>
        <table className="table"><thead><tr><th>Month</th><th className="num">Runs</th><th className="num">Written-analysis requests</th><th className="num">Estimated cost (USD)</th></tr></thead>
          <tbody>{data.months.map((m) => <tr key={m.month}><td>{new Date(m.month).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</td><td className="num">{m.runs}</td><td className="num">{m.calls}</td><td className="num">${Number(m.usd).toFixed(2)}</td></tr>)}
            {!data.months.length && <tr><td colSpan={4} className="muted small">No runs yet.</td></tr>}</tbody></table>
      </Card>
      <p className="tiny muted" style={{ marginTop: 8 }}>Cost estimates use the published per-use prices of the writing service and are indicative only.</p>
    </div>
  );
}

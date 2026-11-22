import React from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useLoad, Card, Loading, Badge, Button, Alert, useAction, fmtDate } from '../../components/ui.jsx';
import RevealHeading from '../../components/motion/RevealHeading.jsx';

export default function Platform() {
  const { user } = useAuth();
  const { data, loading, reload } = useLoad(user?.isPlatformAdmin ? '/platform/organisations' : null);
  const [run, busy] = useAction();
  if (!user?.isPlatformAdmin) return <div className="content"><Alert tone="warn">Only platform administrators can see this page.</Alert></div>;
  if (loading || !data) return <div className="content"><Loading /></div>;
  return (
    <div className="content">
      <div className="page-head"><div><RevealHeading as="h1" text="Organisations" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Platform administration. Investigation content of organisations is not visible here.</p></div></div>
      <Card pad={false}><div className="table-wrap"><table className="table">
        <thead><tr><th>Organisation</th><th>Region</th><th className="num">Members</th><th className="num">Investigations</th><th className="num">Cost, 30 days</th><th>Created</th><th>Status</th><th></th></tr></thead>
        <tbody>{data.map((o) => (
          <tr key={o.id}><td><b>{o.name}</b><div className="tiny muted">{o.slug}</div></td><td className="small">{o.region || '—'}</td><td className="num">{o.members}</td><td className="num">{o.investigations}</td><td className="num">${Number(o.usd_30d).toFixed(2)}</td><td className="small muted">{fmtDate(o.created_at)}</td>
            <td><Badge tone={o.status === 'active' ? 'ok' : 'danger'}>{o.status === 'active' ? 'Active' : 'Suspended'}</Badge></td>
            <td><Button size="sm" busy={busy} onClick={() => run(async () => { await api.patch(`/platform/organisations/${o.id}`, { status: o.status === 'active' ? 'suspended' : 'active' }); reload(); })}>{o.status === 'active' ? 'Suspend' : 'Reactivate'}</Button></td></tr>
        ))}</tbody>
      </table></div></Card>
    </div>
  );
}

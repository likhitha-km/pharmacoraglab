import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye } from 'lucide-react';
import { useLoad, Card, Empty, Loading, ErrorState, StatusBadge, timeAgo } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

export default function Watchlist() {
  const nav = useNavigate();
  const { data, error, loading, reload } = useLoad('/investigations?watching=true');
  return (
    <div className="content">
      <div className="page-head"><div><RevealHeading as="h1" text="Watchlist" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Questions that are re-checked automatically. You are notified when new reports, studies or regulatory actions appear.</p></div></div>
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Loading /> : !data.length ? (
        <Card><Empty icon={Eye} title="No watched questions" art="empty-watchlist">Open an investigation, go to History, and turn on automatic re-checks.</Empty></Card>
      ) : (
        <Card pad={false}><div className="table-wrap"><table className="table">
          <thead><tr><th>Question</th><th>Status</th><th>Assessment</th><th>Updated</th></tr></thead>
          <tbody>{data.map((i) => (
            <tr key={i.id} className="clickable" onClick={() => nav(`/investigations/${i.id}?tab=history`)}>
              <td><b>{i.title}</b><div className="tiny muted">{i.ref} · {i.scope}</div></td><td><StatusBadge status={i.status} /></td><td className="small">{i.assessment || '—'}</td><td className="small muted">{timeAgo(i.updated_at)}</td>
            </tr>
          ))}</tbody>
        </table></div></Card>
      )}
    </div>
  );
}

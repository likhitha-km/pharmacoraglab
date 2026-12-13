import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye } from 'lucide-react';
import { useLoad, Card, Empty, Loading, ErrorState, StatusBadge, timeAgo, fmtDate } from '../components/ui.jsx';

const nextCheck = (i) => { const from = i.watch_last_at ? new Date(i.watch_last_at) : new Date(i.updated_at); const d = new Date(from.getTime() + (i.watch_every_days || 7) * 864e5); return d < new Date() ? 'Next automatic run' : fmtDate(d); };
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
          <thead><tr><th>Question</th><th>Status</th><th>Assessment</th><th>Re-checked</th><th>Last check</th><th>Next check</th></tr></thead>
          <tbody>{data.map((i) => (
            <tr key={i.id} className="clickable" onClick={() => nav(`/investigations/${i.id}?tab=history`)}>
              <td><b>{i.title}</b><div className="tiny muted">{i.ref} · {i.scope}</div></td><td><StatusBadge status={i.status} /></td><td className="small">{i.assessment || '—'}</td><td className="small">Every {i.watch_every_days} days</td><td className="small muted">{i.watch_last_at ? timeAgo(i.watch_last_at) : 'Not yet'}</td><td className="small muted">{nextCheck(i)}</td>
            </tr>
          ))}</tbody>
        </table></div></Card>
      )}
    </div>
  );
}

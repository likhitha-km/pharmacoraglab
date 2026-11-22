import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { useLoad, Card, Empty, Loading, ErrorState, AttentionBadge, PriorityBadge, fmtDate, timeAgo, Badge } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

export default function ReviewQueue() {
  const nav = useNavigate();
  const { data, error, loading, reload } = useLoad('/investigations/review-queue');
  return (
    <div className="content">
      <div className="page-head"><div><RevealHeading as="h1" text="Review queue" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Investigations waiting for a reviewer’s decision.</p></div></div>
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Loading /> : !data.length ? <Card><Empty icon={ClipboardCheck} title="Nothing to review" art="empty-review">When an investigator sends a brief for review, it will appear here.</Empty></Card> : (
        <Card pad={false}><div className="table-wrap"><table className="table">
          <thead><tr><th>Investigation</th><th>Investigator</th><th>Sent</th><th>Due</th></tr></thead>
          <tbody>{data.map((i) => {
            const overdue = i.due_date && new Date(i.due_date) < new Date();
            return (
              <tr key={i.id} className="clickable" onClick={() => nav(`/investigations/${i.id}?tab=review`)}>
                <td><b>{i.title}</b><div className="tiny muted row">{i.ref}<AttentionBadge attention={i.attention} /><PriorityBadge priority={i.priority} /></div></td>
                <td className="small">{i.owner_name}</td>
                <td className="small muted">{timeAgo(i.submitted_at)}</td>
                <td>{i.due_date ? <Badge tone={overdue ? 'danger' : 'outline'}>{overdue ? 'Overdue · ' : ''}{fmtDate(i.due_date)}</Badge> : <span className="muted">—</span>}</td>
              </tr>
            );
          })}</tbody>
        </table></div></Card>
      )}
    </div>
  );
}

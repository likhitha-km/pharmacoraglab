import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { api } from '../api.js';
import { useLoad, Card, Empty, Loading, Button, timeAgo } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

export default function NotificationsPage() {
  const nav = useNavigate();
  const { data, loading, reload } = useLoad('/notifications');
  return (
    <div className="content" style={{ maxWidth: 820 }}>
      <div className="page-head"><div><RevealHeading as="h1" text="Notifications" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Assignments, review requests, decisions, comments and new information on watched questions.</p></div>
        {data?.unread > 0 && <Button onClick={() => api.post('/notifications/read').then(reload)}>Mark all as read</Button>}</div>
      {loading && !data ? <Loading /> : !data?.items?.length ? <Card><Empty icon={Bell} title="Nothing yet">You will be notified about work assigned to you.</Empty></Card> : (
        <Card pad={false}>{data.items.map((n) => (
          <button key={n.id} onClick={() => { api.post('/notifications/read', { ids: [n.id] }); if (n.link) nav(n.link); }}
            style={{ display: 'flex', gap: 10, width: '100%', textAlign: 'left', padding: '12px 18px', border: 0, borderBottom: '1px solid var(--border)', background: n.read_at ? 'transparent' : 'var(--accent-soft)', cursor: 'pointer' }}>
            <span className="dot" style={{ color: n.read_at ? 'transparent' : 'var(--accent)', marginTop: 8 }} />
            <span style={{ flex: 1 }}><b>{n.title}</b>{n.body && <span className="small muted" style={{ display: 'block' }}>{n.body}</span>}</span>
            <span className="tiny muted nowrap">{timeAgo(n.created_at)}</span>
          </button>
        ))}</Card>
      )}
    </div>
  );
}

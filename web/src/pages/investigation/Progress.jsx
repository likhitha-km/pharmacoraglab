import React, { useEffect, useState } from 'react';
import { Check, X, AlertTriangle, Loader2, Circle, MinusCircle } from 'lucide-react';
import { api } from '../../api.js';
import { Button, Card, useAction } from '../../components/ui.jsx';

const ICON = { done: Check, partial: AlertTriangle, running: Loader2, failed: X, cancelled: X, skipped: MinusCircle, waiting: Circle };

/** Live progress of a run. Each step only moves when the real work does. */
export default function Progress({ inv, runId, onDone, canCancel }) {
  const [steps, setSteps] = useState(inv.latestRun?.id === runId ? inv.latestRun.steps : []);
  const [status, setStatus] = useState('running');
  const [elapsed, setElapsed] = useState(0);
  const [run, busy] = useAction();
  useEffect(() => {
    const es = new EventSource(`/api/investigations/${inv.id}/runs/${runId}/stream`, { withCredentials: true });
    es.onmessage = (m) => {
      const ev = JSON.parse(m.data);
      if (ev.steps) setSteps(ev.steps);
      if (ev.type === 'done' || (ev.type === 'snapshot' && ev.status !== 'running')) { setStatus(ev.status); es.close(); setTimeout(() => onDone(ev.status), 600); }
    };
    es.onerror = () => { es.close(); setTimeout(() => onDone('unknown'), 1500); };
    return () => es.close();
  }, [inv.id, runId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [runId]);
  const done = steps.filter((s) => ['done', 'partial'].includes(s.status)).length;
  return (
    <Card title="Investigation in progress" actions={<>
      <span className="small muted">{done} of {steps.length} steps · {elapsed}s</span>
      {canCancel && status === 'running' && <Button size="sm" busy={busy} onClick={() => run(() => api.post(`/investigations/${inv.id}/runs/${runId}/cancel`), 'Stopping after the current step')}>Stop</Button>}
    </>}>
      <div className="stage-rail" aria-live="polite">
        {steps.map((s) => {
          const Icon = ICON[s.status] || Circle;
          return (
            <div key={s.key} className={`stage ${s.status}`}>
              <span className="icon"><Icon size={14} className={s.status === 'running' ? 'spin' : ''} style={s.status === 'running' ? { animation: 'spin 1s linear infinite' } : undefined} /></span>
              <div><div className="title" style={{ color: s.status === 'waiting' ? 'var(--text-3)' : undefined }}>{s.label}</div>{s.detail && <div className="detail">{s.detail}</div>}</div>
              <span className="tiny muted">{s.startedAt && s.finishedAt ? `${Math.max(1, Math.round((new Date(s.finishedAt) - new Date(s.startedAt)) / 1000))}s` : ''}</span>
            </div>
          );
        })}
      </div>
      <p className="tiny muted" style={{ marginTop: 10 }}>You can leave this page — the investigation keeps running and you will be notified when it is ready.</p>
    </Card>
  );
}

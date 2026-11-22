import React, { useEffect, useState } from 'react';
import { MessageCircleQuestion, Loader2, AlertTriangle, ExternalLink, RotateCcw } from 'lucide-react';
import { api } from '../../api.js';
import { Button, Card, useAction, useLoad, timeAgo } from '../../components/ui.jsx';
import { useInspector } from './shared.jsx';

/** Source tags in a follow-up answer: E/M open the inspector, F opens the new article, C names a case-figure table. */
function Refs({ refs, sources }) {
  const { open, evidence, metrics } = useInspector();
  return refs.map((r) => {
    if (/^[EM]\d+$/.test(r) && (evidence.has(r) || metrics.has(r))) {
      return <button key={r} className={`cite ${r.startsWith('M') ? 'm' : 'e'}`} onClick={() => open(r)} aria-label={`Source ${r}`}>{r}</button>;
    }
    const s = sources?.[r];
    if (s?.url) return <a key={r} className="cite e" href={s.url} target="_blank" rel="noreferrer" title={s.title}>{r}</a>;
    return <span key={r} className="cite m" title={s?.title}>{s?.kind === 'figures' ? 'Case figures' : r}</span>;
  });
}

function Answer({ f }) {
  const a = f.answer || {};
  const fresh = Object.entries(f.sources || {}).filter(([, s]) => s.kind === 'new');
  if (f.status === 'running') {
    const last = f.steps?.[f.steps.length - 1];
    return <p className="followup-working"><Loader2 size={14} className="spin" />{last ? `${last.action}: ${last.detail}` : 'The follow-up agent is deciding where to look…'}</p>;
  }
  if (f.status === 'failed') return <p className="small" style={{ color: 'var(--danger)' }}>This question could not be answered right now. Try asking again in a moment.</p>;
  return (
    <>
      {a.statements?.length > 0 && (
        <ul className="followup-answer">{a.statements.map((st, i) => (
          <li key={i} className={st.status === 'partly' ? 'partly' : ''}>
            <span>{st.text} <Refs refs={st.refs} sources={f.sources} /></span>
            {st.note && <span className="followup-note"><AlertTriangle size={13} />{st.note}</span>}
          </li>
        ))}</ul>
      )}
      {a.unanswered && <p className="small" style={{ color: 'var(--text-2)', marginTop: 8 }}>{a.unanswered}</p>}
      {fresh.length > 0 && (
        <div className="followup-sources">
          <div className="tiny muted">New sources found for this question</div>
          {fresh.map(([ref, s]) => <a key={ref} href={s.url} target="_blank" rel="noreferrer"><span className="cite e">{ref}</span>{s.title}{s.year ? ` (${s.year})` : ''}<ExternalLink size={12} /></a>)}
        </div>
      )}
      {f.steps?.length > 0 && (
        <details className="agent-log">
          <summary>How this was answered</summary>
          <ol>{f.steps.map((s, i) => <li key={i}><b>{s.action}.</b> <span className="muted">{s.detail}</span></li>)}</ol>
        </details>
      )}
    </>
  );
}

/**
 * Follow-up questions about an investigation, answered by the follow-up agent. Answers are automatic,
 * cite their sources, and stay separate from the reviewed brief.
 */
export default function FollowUps({ inv }) {
  const list = useLoad(`/investigations/${inv.id}/followups`);
  const [text, setText] = useState('');
  const [run, busy] = useAction();
  const canAsk = (inv.access.canRun || inv.access.canEdit || inv.access.canReview) && !!inv.current_run_id;
  const running = (list.data || []).some((f) => f.status === 'running');
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => list.reload(), 2500);
    return () => clearInterval(t);
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  const ask = (question) => run(async () => { await api.post(`/investigations/${inv.id}/followups`, { question }); setText(''); await list.reload(); });

  return (
    <Card icon={MessageCircleQuestion} title="Follow-up questions" className="followups">
      <p className="small muted" style={{ marginBottom: 12 }}>Ask about something the brief does not cover, such as a patient group, a time period or another reaction. The follow-up agent searches this investigation’s evidence, the case figures and new literature, then answers with sources. Answers are automatic and are not part of the reviewed brief.</p>
      {canAsk && (
        <form className="followup-ask" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 5) ask(text.trim()); }}>
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={400} placeholder="e.g. Is the risk different in patients over 65?" aria-label="Follow-up question" disabled={running} />
          <Button variant="primary" busy={busy} disabled={text.trim().length < 5 || running}>Ask</Button>
        </form>
      )}
      {!inv.current_run_id && <p className="small muted">Follow-up questions become available once the investigation has run.</p>}
      <div className="followup-list">
        {(list.data || []).map((f) => (
          <article key={f.id} className="followup">
            <header>
              <b>{f.question}</b>
              <span className="tiny muted">{f.asked_by_name} · {timeAgo(f.created_at)}{f.status === 'answered' ? ' · automatic answer, check the sources' : ''}</span>
            </header>
            <Answer f={f} />
            {f.status === 'failed' && canAsk && <Button size="sm" icon={RotateCcw} onClick={() => ask(f.question)} disabled={running}>Ask again</Button>}
          </article>
        ))}
      </div>
    </Card>
  );
}

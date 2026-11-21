import React, { useMemo, useState } from 'react';
import { Send, CheckCircle2, XCircle, RotateCcw, MessageSquare, AtSign, Check, Undo2 } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Alert, Avatar, Badge, Button, Card, Field, useAction, useLoad, timeAgo, fmtDateTime } from '../../components/ui.jsx';
import { CiteChips } from './shared.jsx';

const ACTION_LABEL = {
  submitted: 'submitted for review', approved: 'approved', changes_requested: 'requested changes', returned: 'returned for more investigation',
  rejected: 'rejected', reopened: 'reopened', claim_confirmed: 'confirmed a statement', claim_marked_unverified: 'marked a statement as not verified',
};

export default function ReviewTab({ inv, brief, reload, anchor, setAnchor }) {
  const { user } = useAuth();
  const comments = useLoad(`/investigations/${inv.id}/comments`);
  const people = useLoad('/org/people');
  const [body, setBody] = useState('');
  const [mentions, setMentions] = useState([]);
  const [reason, setReason] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [note, setNote] = useState('');
  const [run, busy] = useAction();
  const reviewers = (people.data || []).filter((p) => p.id !== inv.owner_id && ['medical_reviewer', 'pv_lead'].includes(p.role_key) || inv.members.some((m) => m.id === p.id && m.role === 'reviewer'));
  const currentReviewers = inv.members.filter((m) => m.role === 'reviewer');
  const partly = useMemo(() => (brief?.content?.sections || []).flatMap((s) => s.claims).filter((c) => c.status === 'partly').length, [brief]);
  const history = (brief?.reviewActions || []).filter((a) => !a.claim_id || true);

  const post = () => run(async () => {
    await api.post(`/investigations/${inv.id}/comments`, { body, anchor, mentions });
    setBody(''); setMentions([]); setAnchor(null); comments.reload();
  }, 'Comment added');
  const decide = (decision) => run(async () => { await api.post(`/investigations/${inv.id}/review`, { decision, reason: reason || undefined }); setReason(''); await reload(); }, 'Decision recorded');
  const submit = () => run(async () => { await api.post(`/investigations/${inv.id}/submit`, { reviewerId: reviewer || undefined, note: note || undefined }); setNote(''); await reload(); }, 'Sent for review');

  const threads = (comments.data || []).filter((c) => !c.parent_id);
  return (
    <div className="split">
      <div className="stack" style={{ gap: 16 }}>
        {inv.status === 'pending_review' && inv.access.canReview && (
          <Card title="Your review decision">
            <div className="stack">
              {partly > 0 && <Alert tone="warn">{partly} statement{partly > 1 ? 's' : ''} still need{partly === 1 ? 's' : ''} confirmation in the brief. Confirm, edit or remove {partly > 1 ? 'them' : 'it'} before approving.</Alert>}
              {!inv.access.canApprove && <Alert tone="info">{inv.owner_id === user.id ? 'You own this investigation, so someone else must approve it.' : 'Your role can review and request changes, but not approve.'}</Alert>}
              <Field label="Reason or note" hint="Required when requesting changes, returning or rejecting. Recorded with your name and the time."><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              <div className="row-wrap">
                <Button variant="primary" icon={CheckCircle2} busy={busy} disabled={!inv.access.canApprove || partly > 0} onClick={() => decide('approve')}>Approve and sign off</Button>
                <Button icon={RotateCcw} busy={busy} disabled={reason.trim().length < 3} onClick={() => decide('request_changes')}>Request changes</Button>
                <Button icon={Undo2} busy={busy} disabled={reason.trim().length < 3} onClick={() => decide('return_for_investigation')}>Return for more investigation</Button>
                <Button variant="danger" icon={XCircle} busy={busy} disabled={reason.trim().length < 3} onClick={() => decide('reject')}>Reject</Button>
              </div>
              <p className="tiny muted">Approval confirms the findings were reviewed by a person. It records who approved which version, and when.</p>
            </div>
          </Card>
        )}
        {['in_progress', 'changes_requested'].includes(inv.status) && inv.access.canEdit && inv.current_brief_version > 0 && (
          <Card title="Send for review">
            <div className="stack">
              {inv.status === 'changes_requested' && inv.lastReview?.reason && <Alert tone="warn" title={`${inv.lastReview.actor} asked for changes`}>{inv.lastReview.reason}</Alert>}
              <div className="grid grid-2">
                <Field label="Reviewer" hint={currentReviewers.length ? `Current: ${currentReviewers.map((r) => r.name).join(', ')}` : 'Choose who should review.'}>
                  <select className="select" value={reviewer} onChange={(e) => setReviewer(e.target.value)}><option value="">{currentReviewers.length ? 'Keep current reviewer' : 'Choose a reviewer…'}</option>
                    {reviewers.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.role}</option>)}</select>
                </Field>
                <Field label="Note for the reviewer (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              </div>
              <div><Button variant="primary" icon={Send} busy={busy} disabled={!reviewer && !currentReviewers.length} onClick={submit}>Send version {inv.current_brief_version} for review</Button></div>
            </div>
          </Card>
        )}
        {inv.status === 'reviewed' && inv.lastReview && <Alert tone="ok" title={`Approved by ${inv.lastReview.actor}`}>{fmtDateTime(inv.lastReview.created_at)}{inv.lastReview.reason ? ` — “${inv.lastReview.reason}”` : ''}</Alert>}

        <Card title={<span className="row"><MessageSquare size={16} />Discussion</span>}>
          <div className="stack" style={{ gap: 14 }}>
            {threads.length === 0 && <p className="small muted">No comments yet. Hover a statement in the brief, or open a source, to comment on it directly.</p>}
            {threads.map((c) => (
              <div key={c.id} className="comment" style={{ opacity: c.resolved_at ? 0.6 : 1 }}>
                <Avatar name={c.author_name} />
                <div style={{ flex: 1 }}>
                  <div className="spread"><span><b>{c.author_name}</b> <span className="tiny muted">{timeAgo(c.created_at)}</span></span>
                    {inv.access.canComment && <button className="btn btn-sm btn-ghost" onClick={() => api.patch(`/investigations/${inv.id}/comments/${c.id}`, { resolved: !c.resolved_at }).then(comments.reload)}>{c.resolved_at ? 'Reopen' : <><Check size={13} />Resolve</>}</button>}</div>
                  {c.anchor && <div className="tiny muted">On <CiteChips refs={c.anchor.type === 'claim' ? [] : [c.anchor.id]} />{c.anchor.type === 'claim' && <Badge>statement {c.anchor.id}</Badge>}</div>}
                  <p style={{ whiteSpace: 'pre-wrap', marginTop: 2 }}>{c.body}</p>
                </div>
              </div>
            ))}
            {inv.access.canComment && (
              <div className="stack-sm">
                {anchor && <div className="row small">Commenting on <Badge tone="accent">{anchor.type === 'claim' ? 'statement' : anchor.type === 'figure' ? 'figure' : 'source'} {anchor.id}</Badge><button className="btn btn-sm btn-ghost" onClick={() => setAnchor(null)}>Clear</button></div>}
                <textarea className="textarea" placeholder="Write a comment…" value={body} onChange={(e) => setBody(e.target.value)} />
                <div className="spread">
                  <div className="row"><AtSign size={14} className="muted" /><select className="select" style={{ maxWidth: 240, minHeight: 30 }} value="" onChange={(e) => e.target.value && setMentions((m) => [...new Set([...m, e.target.value])])}>
                    <option value="">Notify someone…</option>{(people.data || []).filter((p) => p.id !== user.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                    {mentions.map((id) => <span key={id} className="chip on">{people.data?.find((p) => p.id === id)?.name}<button onClick={() => setMentions((m) => m.filter((x) => x !== id))}>×</button></span>)}</div>
                  <Button variant="primary" size="sm" busy={busy} disabled={!body.trim()} onClick={post}>Comment</Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
      <Card title="Review history">
        {history.length === 0 ? <p className="small muted">No review activity yet.</p> : (
          <div className="timeline">{[...history].reverse().map((a, i) => (
            <div key={i} className="timeline-item"><div>
              <div className="small"><b>{a.actor}</b> {ACTION_LABEL[a.action] || a.action.replace(/_/g, ' ')}{a.claim_id ? ` ${a.claim_id}` : ''}{a.brief_version ? <span className="muted"> · v{a.brief_version}</span> : ''}</div>
              {a.reason && <div className="small muted">“{a.reason}”</div>}
              <div className="tiny muted">{fmtDateTime(a.created_at)}</div>
            </div></div>
          ))}</div>
        )}
      </Card>
    </div>
  );
}

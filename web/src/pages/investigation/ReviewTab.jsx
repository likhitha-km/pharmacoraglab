import React, { useMemo, useState } from 'react';
import { Send, CheckCircle2, XCircle, RotateCcw, MessageSquare, AtSign, Check, Undo2, Paperclip, Download, Trash2, Gavel, History } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Alert, Avatar, Badge, Button, Card, Field, useAction, useLoad, timeAgo, fmtDateTime } from '../../components/ui.jsx';
import { CiteChips } from './shared.jsx';

const ACTION_LABEL = {
  submitted: 'submitted for review', approved: 'approved', changes_requested: 'requested changes', returned: 'returned for more investigation',
  rejected: 'rejected', reopened: 'reopened', claim_confirmed: 'confirmed a statement', claim_marked_unverified: 'marked a statement as not verified',
};

const kb = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Files kept with this investigation: source documents, assessments, correspondence. */
function Attachments({ inv }) {
  const { user } = useAuth();
  const files = useLoad(`/investigations/${inv.id}/attachments`);
  const [note, setNote] = useState('');
  const [run, busy] = useAction();
  const input = React.useRef(null);
  const upload = (file) => run(async () => {
    const fd = new FormData(); fd.append('file', file); if (note.trim()) fd.append('note', note.trim());
    await api.upload(`/investigations/${inv.id}/attachments`, fd); setNote(''); if (input.current) input.current.value = ''; await files.reload();
  }, 'File attached');
  return (
    <Card icon={Paperclip} title="Attachments">
      {!files.data ? <p className="small muted">Loading…</p> : files.data.length === 0 ? <p className="small muted">No files yet. Attach source documents, assessments or correspondence so the team works from the same material.</p> : (
        <ul className="attach-list">{files.data.map((f) => (
          <li key={f.id}>
            <div className="attach-main"><b className="truncate" title={f.file_name}>{f.file_name}</b>
              <span className="tiny muted">{kb(f.size_bytes)} · {f.uploaded_by_name} · {timeAgo(f.created_at)}</span>
              {f.note && <span className="small" style={{ color: 'var(--text-2)' }}>{f.note}</span>}</div>
            <div className="row">
              <Button size="sm" variant="ghost" icon={Download} aria-label={`Download ${f.file_name}`} onClick={() => run(() => api.download(`/investigations/${inv.id}/attachments/${f.id}`))} />
              {(f.uploaded_by === user.id || inv.access.canEdit) && <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Remove ${f.file_name}`} busy={busy} onClick={() => run(async () => { await api.del(`/investigations/${inv.id}/attachments/${f.id}`); await files.reload(); }, 'File removed')} />}
            </div>
          </li>
        ))}</ul>
      )}
      {inv.access.canComment && (
        <div className="stack-sm" style={{ marginTop: 12 }}>
          <input className="input" placeholder="Note about the file (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          <label className="btn btn-sm attach-pick">
            <Paperclip size={14} />{busy ? 'Attaching…' : 'Attach a file'}
            <input ref={input} type="file" className="sr-only" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.png,.jpg,.jpeg" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} disabled={busy} />
          </label>
          <p className="tiny muted">PDF, Word, Excel, CSV, text or images, up to 10 MB. Everyone who can see this investigation can download them.</p>
        </div>
      )}
    </Card>
  );
}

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
      <div className="stack stack-lg">
        {inv.status === 'pending_review' && inv.access.canReview && (
          <Card icon={Gavel} title="Your review decision">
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
          <Card icon={Send} title="Send for review">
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

        <Card icon={MessageSquare} title="Discussion">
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
      <div className="stack stack-lg">
      <Card icon={History} title="Review history">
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
      <Attachments inv={inv} />
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { FileText, BarChart3, BookOpen, Landmark, Scale, AlertCircle, ListChecks, CheckCircle2, AlertTriangle, Pencil, Trash2, Check, MessageSquare, Plus, RotateCcw, ShieldCheck, Info, FileWarning } from 'lucide-react';
import { api } from '../../api.js';
import { Alert, Badge, Button, Card, Empty, Field, Modal, useAction, fmtDateTime } from '../../components/ui.jsx';
import { CiteChips } from './shared.jsx';
import ChapterIndex from '../../components/motion/ChapterIndex.jsx';
import { useActiveChapter } from '../../hooks/motion.js';

const SECTION_ICON = { summary: FileText, cases: BarChart3, literature: BookOpen, regulatory: Landmark, contradictions: Scale, limitations: AlertCircle, next_steps: ListChecks };
function SectionIcon({ k }) { const I = SECTION_ICON[k]; return I ? <span className="sec-icon" aria-hidden="true"><I size={18} strokeWidth={2.2} /></span> : null; }

const LEVELS = ['insufficient', 'limited', 'moderate', 'strong'];
const STRENGTH_LABEL = { strong: 'Strong evidence of an association', moderate: 'Moderate evidence of an association', limited: 'Limited evidence', insufficient: 'Insufficient evidence to judge' };

// Key figures in a statement (counts, percentages, "172-fold") are set in bold so they can be
// found at a glance. Years, allele names (HLA-B*15:02) and reference codes are left as written.
const FIGURE = /(?<![\w*:./-])\d+(?:,\d{3})*(?:\.\d+)?(?:\s?%|-fold)?(?:\s\(\d[\d.,]*\s?%\))?(?![\w:*])/g;
function Figures({ text }) {
  const out = []; let last = 0;
  for (const m of String(text || '').matchAll(FIGURE)) {
    if (/^(19|20)\d\d$/.test(m[0])) continue;
    out.push(text.slice(last, m.index), <strong key={m.index} className="fig">{m[0]}</strong>); last = m.index + m[0].length;
  }
  out.push(String(text || '').slice(last));
  return out;
}

function EditClaim({ claim, onSave, onClose, sections }) {
  const [text, setText] = useState(claim?.text || '');
  const [refs, setRefs] = useState((claim?.refs || []).join(', '));
  const [section, setSection] = useState(sections?.[0]?.key);
  const [run, busy] = useAction();
  return (
    <Modal title={claim ? `Edit statement ${claim.id}` : 'Add a statement'} onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" busy={busy} disabled={text.trim().length < 3} onClick={() => run(async () => { await onSave({ text: text.trim(), refs: refs.split(/[\s,]+/).filter(Boolean), section }); onClose(); })}>Save</Button>
    </>}>
      <div className="stack">
        {!claim && <Field label="Section"><select className="select" value={section} onChange={(e) => setSection(e.target.value)}>{sections.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}</select></Field>}
        <Field label="Wording"><textarea className="textarea" rows={5} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Field label="Sources" hint="Reference numbers such as E3 or M2, separated by commas. Your wording will be marked as written by you."><input className="input" value={refs} onChange={(e) => setRefs(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function StrengthMeter({ strength }) {
  const idx = LEVELS.indexOf(strength);
  return <div className="strength-meter" aria-label={STRENGTH_LABEL[strength]}>{LEVELS.map((l, i) => <span key={l} className={i <= idx ? 'on' : ''} />)}</div>;
}

/** Older runs title-cased every word of reaction names ("Reaction With Eosinophilia And…"); keep joining words lower case. */
const joinWordsLower = (r) => r.replace(/(?<=\S )(With|And|Of|Or|The|In|To|For|Without)\b(?= \S)/g, (w) => w.toLowerCase());

export default function BriefTab({ inv, brief, reload, onComment, versionView }) {
  const [run, busy] = useAction();
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [assess, setAssess] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const chapters = (brief?.content?.sections || []).filter((sec) => sec.claims.length > 0)
    .map((sec, i) => ({ id: `brief-${sec.key}`, key: sec.key, num: String(i + 1).padStart(2, '0'), title: sec.title }));
  const activeChapter = useActiveChapter(chapters.map((ch) => ch.id));
  if (!brief) return <Empty icon={FileWarning} title="No brief yet">Confirm the plan and run the investigation to prepare a brief.</Empty>;
  const c = brief.content;
  const v = c.verification || {};
  const canChange = !versionView && (inv.access.canEdit || inv.access.canReview) && !['reviewed', 'archived'].includes(inv.status);
  const op = (ops, msg) => run(async () => { await api.patch(`/investigations/${inv.id}/brief`, { ops }); await reload(); }, msg);
  const gaps = (c.coverage || []).filter((x) => x.status === 'unavailable');

  return (
    <div className="stack stack-lg">
      {versionView && <Alert tone="info">You are viewing version {brief.version} from {fmtDateTime(brief.created_at)}. It cannot be changed.</Alert>}
      {c.notice && <Alert tone="warn">{c.notice}</Alert>}
      {gaps.length > 0 && <Alert tone="warn" title="Some sources could not be searched">{gaps.map((g) => g.source).join(', ')}. The brief says so in its limitations; consider running again later.</Alert>}

      <div className="grid grid-2 brief-top" data-reveal-stagger>
        <div className="assessment">
          <ShieldCheck size={22} style={{ color: 'var(--accent)', flex: 'none' }} />
          <div style={{ flex: 1 }}>
            <div className="spread"><h4>Overall assessment</h4>{canChange && inv.access.canReview && <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setAssess(true)}>Change</Button>}</div>
            <div style={{ fontWeight: 650, fontSize: 16, marginTop: 4 }}>{c.assessment?.label}</div>
            <StrengthMeter strength={c.assessment?.strength} />
            <p className="assessment-why">{c.assessment?.rationale}</p>
            {c.assessment?.changedBy && <p className="tiny" style={{ color: 'var(--official)', marginTop: 4 }}>Changed by {c.assessment.changedBy.name}</p>}
            {c.assessment?.ruleCheck && c.assessment.ruleCheck !== c.assessment.strength && <p className="tiny muted" style={{ marginTop: 4 }}>A fixed-rule check of the same evidence suggests “{STRENGTH_LABEL[c.assessment.ruleCheck]?.toLowerCase()}”.</p>}
            <p className="tiny muted" style={{ marginTop: 6 }}>This describes the strength of evidence for an association. It is not a judgement that the medicine causes the reaction.</p>
          </div>
        </div>
        <div className="assessment">
          <CheckCircle2 size={22} style={{ color: v.partly ? 'var(--warn)' : 'var(--ok)', flex: 'none' }} />
          <div style={{ flex: 1 }}>
            <h4>Statement checking</h4>
            <div style={{ fontWeight: 650, fontSize: 16, marginTop: 4 }}>{v.supported ?? 0} of {v.statements ?? 0} statements confirmed against their sources</div>
            <div className="row-wrap" style={{ marginTop: 8 }}>
              {v.partly > 0 && <Badge tone="warn"><AlertTriangle size={12} />{v.partly} need confirmation</Badge>}
              {v.removed > 0 && <button className="badge" style={{ border: 0, cursor: 'pointer' }} onClick={() => setShowRemoved((s) => !s)}>{v.removed} removed — not supported</button>}
              {v.wordingAdjusted > 0 && <Badge>{v.wordingAdjusted} reworded to avoid overstatement</Badge>}
              {v.personalInfoHidden > 0 && <Badge>Personal details hidden</Badge>}
            </div>
            <p className="tiny muted" style={{ marginTop: 8 }}>Every figure in a statement must appear in its source, and each statement is checked for whether its sources really say it.{v.meaningCheck === false ? ' The automatic meaning check was not available for this version.' : ''}</p>
          </div>
        </div>
      </div>

      {c.attention?.reasons?.length > 0 && (
        <Alert tone={c.attention.level === 'high' ? 'danger' : 'warn'} title={`Suggested priority: ${c.attention.level}`}>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{c.attention.reasons.map((r) => <li key={r}>{joinWordsLower(r)}</li>)}</ul>
          <div className="tiny muted" style={{ marginTop: 6 }}>A suggestion to help prioritise — the decision is yours.</div>
        </Alert>
      )}

      {showRemoved && c.removed?.length > 0 && (
        <Card icon={FileWarning} title="Statements removed during checking">
          <div className="stack">{c.removed.map((r) => (
            <div key={r.id} className="spread" style={{ alignItems: 'flex-start' }}>
              <div><div style={{ textDecoration: 'line-through', color: 'var(--text-3)' }}>{r.text}</div><div className="small" style={{ color: 'var(--warn)' }}>{r.reason}</div>{r.removedBy && <div className="tiny muted">Removed by {r.removedBy.name}</div>}</div>
              {canChange && <Button size="sm" icon={RotateCcw} onClick={() => op([{ op: 'restore', claimId: r.id }], 'Statement restored')}>Restore</Button>}
            </div>
          ))}</div>
        </Card>
      )}

      <div className="brief-layout">
      <ChapterIndex chapters={chapters} active={activeChapter} title="In this brief" />
      <Card>
        <div className="spread" style={{ marginBottom: 28 }}>
          <div className="small muted">{c.scope}</div>
          {canChange && <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add statement</Button>}
        </div>
        <article className="brief">
          {c.sections.map((s) => s.claims.length > 0 && (
            <section key={s.key} id={`brief-${s.key}`}>
              <h2 data-reveal><span className="ch-n">{chapters.find((ch) => ch.key === s.key)?.num}</span><SectionIcon k={s.key} />{s.title}</h2>
              <ul data-reveal-stagger>{s.claims.map((cl) => (
                <li key={cl.id} className={`claim ${cl.status === 'partly' ? 'partly' : ''} ${cl.origin === 'reviewer' ? 'reviewer' : ''}`}>
                  <span><Figures text={cl.text} /></span> <CiteChips refs={cl.refs} />
                  {cl.status === 'partly' && <div className="note"><AlertTriangle size={12} style={{ verticalAlign: -1 }} /> Needs confirmation. {(cl.notes || []).join(' ')}</div>}
                  {(cl.origin === 'reviewer' || cl.endorsedBy || cl.addedByCheck || cl.wordingAdjusted) && (
                    <div className="tagline">
                      {cl.origin === 'reviewer' && `Written by ${cl.author?.name || 'a reviewer'}`}
                      {cl.endorsedBy && `Confirmed by ${cl.endorsedBy.name}`}
                      {cl.addedByCheck && 'Added by the balance check so contradicting evidence and gaps are always shown'}
                      {cl.wordingAdjusted && ' · Reworded to avoid overstatement'}
                    </div>
                  )}
                  <div className="claim-tools">
                    <button className="btn btn-sm btn-ghost btn-icon" title="Comment" aria-label="Comment on this statement" onClick={() => onComment({ type: 'claim', id: cl.id })}><MessageSquare size={14} /></button>
                    {canChange && cl.status === 'partly' && <button className="btn btn-sm btn-ghost btn-icon" title="Confirm — I checked the source" aria-label="Confirm statement" onClick={() => op([{ op: 'endorse', claimId: cl.id }], 'Statement confirmed')}><Check size={14} /></button>}
                    {canChange && <button className="btn btn-sm btn-ghost btn-icon" title="Edit wording" aria-label="Edit statement" onClick={() => setEditing(cl)}><Pencil size={14} /></button>}
                    {canChange && <button className="btn btn-sm btn-ghost btn-icon" title="Remove" aria-label="Remove statement" onClick={() => op([{ op: 'remove', claimId: cl.id, reason: 'Removed by reviewer' }], 'Statement removed')}><Trash2 size={14} /></button>}
                  </div>
                </li>
              ))}</ul>
            </section>
          ))}
        </article>
        <div className="divider" />
        <p className="tiny muted row"><Info size={12} />Version {brief.version} · {brief.origin === 'reviewer' ? 'edited by a person' : c.writtenBy === 'assisted' ? 'drafted with automated assistance and checked' : 'built from figures and source passages'} · {fmtDateTime(brief.created_at)}</p>
      </Card>
      </div>

      {busy && <div className="small muted">Saving…</div>}
      {editing && <EditClaim claim={editing} onClose={() => setEditing(null)} onSave={(d) => op([{ op: 'edit', claimId: editing.id, text: d.text, refs: d.refs }], 'Statement updated')} />}
      {adding && <EditClaim sections={c.sections} onClose={() => setAdding(false)} onSave={(d) => op([{ op: 'add', section: d.section, text: d.text, refs: d.refs }], 'Statement added')} />}
      {assess && <AssessmentEdit c={c} onClose={() => setAssess(false)} onSave={(d) => op([{ op: 'assessment', ...d }], 'Assessment updated')} />}
    </div>
  );
}

function AssessmentEdit({ c, onClose, onSave }) {
  const [strength, setStrength] = useState(c.assessment?.strength);
  const [rationale, setRationale] = useState(c.assessment?.rationale || '');
  const [run, busy] = useAction();
  return (
    <Modal title="Change overall assessment" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} onClick={() => run(async () => { await onSave({ strength, rationale }); onClose(); })}>Save</Button></>}>
      <div className="stack">
        <Field label="Strength of evidence"><select className="select" value={strength} onChange={(e) => setStrength(e.target.value)}>{LEVELS.slice().reverse().map((l) => <option key={l} value={l}>{STRENGTH_LABEL[l]}</option>)}</select></Field>
        <Field label="Reasoning" hint="Recorded with your name and kept in the version history."><textarea className="textarea" rows={5} value={rationale} onChange={(e) => setRationale(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { FileText, BookOpen, BarChart3, MessagesSquare, History, ScrollText, ListChecks, Download, Users, MoreHorizontal, Play, Archive, Copy, RotateCcw, Eye, CalendarClock, Pencil } from 'lucide-react';
import { api } from '../../api.js';
import {
  useLoad, Loading, ErrorState, Tabs, Button, Dropdown, Modal, Field, Confirm, Badge, Alert, useAction,
  StatusBadge, PriorityBadge, AttentionBadge, fmtDate, fmtDateTime, timeAgo, Avatar,
} from '../../components/ui.jsx';
import { InspectorCtx, InspectorDrawer } from './shared.jsx';
import RevealHeading from '../../components/motion/RevealHeading.jsx';
import PlanPanel from './PlanPanel.jsx';
import Progress from './Progress.jsx';
import BriefTab from './BriefTab.jsx';
import EvidenceTab from './EvidenceTab.jsx';
import CasesTab from './CasesTab.jsx';
import ReviewTab from './ReviewTab.jsx';
import HistoryTab from './HistoryTab.jsx';
import FollowUps from './FollowUps.jsx';

const ROLE_LABEL = { owner: 'Owner', investigator: 'Investigator', reviewer: 'Reviewer', collaborator: 'Collaborator', viewer: 'Viewer' };

function PeopleModal({ inv, onClose, reload }) {
  const people = useLoad('/org/people');
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState('collaborator');
  const [run, busy] = useAction();
  const canManage = inv.access.canAssign || inv.access.invRole === 'owner';
  const available = (people.data || []).filter((p) => !inv.members.some((m) => m.id === p.id));
  return (
    <Modal title="People on this investigation" onClose={onClose}>
      <div className="stack">
        {inv.members.map((m) => (
          <div key={m.id} className="spread">
            <div className="row"><Avatar name={m.name} /><div><div style={{ fontWeight: 550 }}>{m.name}</div><div className="tiny muted">{m.email}</div></div></div>
            <div className="row"><Badge tone={m.role === 'owner' ? 'accent' : m.role === 'reviewer' ? 'warn' : 'outline'}>{ROLE_LABEL[m.role]}</Badge>
              {canManage && m.role !== 'owner' && <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api.del(`/investigations/${inv.id}/members/${m.id}`); await reload(); })}>Remove</Button>}
              {canManage && m.role !== 'owner' && ['investigator'].includes(m.role) && <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api.post(`/investigations/${inv.id}/transfer`, { userId: m.id }); await reload(); }, 'Ownership transferred')}>Make owner</Button>}
            </div>
          </div>
        ))}
        {canManage && (
          <div className="stack-sm" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div className="label">Add someone</div>
            <div className="row">
              <select className="select" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Choose a person…</option>{available.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.role}</option>)}</select>
              <select className="select" style={{ maxWidth: 160 }} value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="investigator">Investigator</option>{inv.access.canAssign && <option value="reviewer">Reviewer</option>}<option value="collaborator">Collaborator</option><option value="viewer">Viewer</option>
              </select>
              <Button variant="primary" busy={busy} disabled={!userId} onClick={() => run(async () => { await api.post(`/investigations/${inv.id}/members`, { userId, role }); setUserId(''); await reload(); }, 'Added')}>Add</Button>
            </div>
            <p className="tiny muted">Investigators can edit and run; reviewers can annotate and sign off; collaborators can read and comment; viewers can read.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}

function DetailsModal({ inv, onClose, reload }) {
  const teams = useLoad('/org/teams');
  const [f, setF] = useState({ title: inv.title, objective: inv.objective || '', priority: inv.priority, dueDate: inv.due_date ? String(inv.due_date).slice(0, 10) : '', visibility: inv.visibility, teamId: inv.team_id || '', tags: (inv.tags || []).join(', ') });
  const [run, busy] = useAction();
  const save = () => run(async () => {
    await api.patch(`/investigations/${inv.id}`, { title: f.title, objective: f.objective || null, priority: f.priority, dueDate: f.dueDate || null, visibility: f.visibility, teamId: f.teamId || null, tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean) });
    await reload(); onClose();
  }, 'Saved');
  return (
    <Modal title="Investigation details" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} onClick={save}>Save</Button></>}>
      <div className="stack">
        <Field label="Title"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Objective"><textarea className="textarea" value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })} /></Field>
        <div className="grid grid-2">
          <Field label="Priority"><select className="select" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></Field>
          <Field label="Due date"><input type="date" className="input" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
          <Field label="Who can see it"><select className="select" value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value })}><option value="members">Only people added</option><option value="team">A team</option><option value="organisation">Everyone in the organisation</option></select></Field>
          <Field label="Team"><select className="select" value={f.teamId} onChange={(e) => setF({ ...f, teamId: e.target.value })}><option value="">None</option>{(teams.data || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        </div>
        <Field label="Tags" hint="Separate with commas"><input className="input" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function ActivityTab({ inv }) {
  const { data, loading } = useLoad(`/investigations/${inv.id}/activity`, [inv.updated_at]);
  if (loading && !data) return <Loading />;
  return (
    <div className="card" style={{ padding: '8px 18px' }}>
      <div className="timeline">{(data || []).map((a) => (
        <div key={a.seq} className="timeline-item"><div><div className="small">{a.summary}</div><div className="tiny muted">{a.actor_name || 'Automatic'} · {fmtDateTime(a.created_at)}</div></div></div>
      ))}</div>
      <p className="tiny muted" style={{ padding: '8px 0' }}>This log is tamper-evident: each entry is linked to the one before it.</p>
    </div>
  );
}

export default function InvestigationView() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const inv = useLoad(`/investigations/${id}`);
  const [version, setVersion] = useState(null);
  const brief = useLoad(inv.data?.current_brief_version ? `/investigations/${id}/brief${version ? `?version=${version}` : ''}` : null, [inv.data?.current_brief_version, version]);
  const evidence = useLoad(inv.data?.current_run_id ? `/investigations/${id}/evidence${brief.data?.run_id ? `?run=${brief.data.run_id}` : ''}` : null, [inv.data?.current_run_id, brief.data?.run_id]);
  const cases = useLoad(inv.data?.current_run_id ? `/investigations/${id}/cases${brief.data?.run_id ? `?run=${brief.data.run_id}` : ''}` : null, [inv.data?.current_run_id, brief.data?.run_id]);
  const [inspect, setInspect] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const [modal, setModal] = useState(null);
  const [liveRun, setLiveRun] = useState(null);
  const [run, busy] = useAction();
  const tab = sp.get('tab') || 'brief';
  const setTab = (t) => setSp((p) => { const n = new URLSearchParams(p); n.set('tab', t); n.delete('ref'); return n; }, { replace: true });

  useEffect(() => { const r = sp.get('ref'); if (r) setInspect(r); }, [sp]);
  useEffect(() => {
    if (inv.data?.run_state === 'running' && inv.data.latestRun?.status === 'running') setLiveRun(inv.data.latestRun.id);
  }, [inv.data?.run_state, inv.data?.latestRun?.id]); // eslint-disable-line

  const reloadAll = useCallback(async () => { await inv.reload(); }, [inv]);
  const evMap = useMemo(() => new Map([...(evidence.data?.items || []), ...(evidence.data?.excluded || [])].map((e) => [e.ref, e])), [evidence.data]);
  const mMap = useMemo(() => new Map((cases.data?.analysis?.metrics || []).map((m) => [m.id, m])), [cases.data]);

  if (inv.error) return <div className="content"><ErrorState error={inv.error} onRetry={inv.reload} /></div>;
  if (!inv.data) return <div className="content"><Loading lines={8} /></div>;
  const d = inv.data;
  const a = d.access;
  // Before the first brief exists, the plan is the whole page; afterwards it is one tab.
  const needsPlan = !d.current_brief_version && !liveRun && d.run_state !== 'running';
  const exportIt = (format) => run(() => api.download(`/investigations/${id}/export?format=${format}${version ? `&version=${version}` : ''}`), 'Download started');
  const startRun = () => run(async () => { const r = await api.post(`/investigations/${id}/run`); setLiveRun(r.runId); await inv.reload(); });
  const onRunDone = async () => { setLiveRun(null); setVersion(null); await inv.reload(); brief.reload(); evidence.reload(); cases.reload(); };
  const comment = (anc) => { setAnchor(anc); setInspect(null); setTab('review'); };
  const counts = { supporting: 0, contradicting: 0, inconclusive: 0 };
  (evidence.data?.items || []).forEach((e) => { counts[e.stance] = (counts[e.stance] || 0) + 1; });

  const tabs = [
    { key: 'brief', label: 'Brief', icon: FileText },
    { key: 'evidence', label: 'Evidence', icon: BookOpen, count: evidence.data?.items?.length },
    { key: 'cases', label: 'Cases & patterns', icon: BarChart3 },
    { key: 'review', label: 'Review & discussion', icon: MessagesSquare },
    { key: 'history', label: 'History', icon: History },
    { key: 'plan', label: 'Plan', icon: ListChecks },
    { key: 'activity', label: 'Activity', icon: ScrollText },
  ];

  return (
    <InspectorCtx.Provider value={{ open: setInspect, evidence: evMap, metrics: mMap }}>
      <div className="content">
        <div className="small muted" style={{ marginBottom: 6 }}><Link to="/investigations">Investigations</Link> / {d.ref}</div>
        <div className="inv-head">
          <div style={{ minWidth: 0, flex: 1 }}>
            <RevealHeading as="h1" text={d.title} />
            <div className="inv-meta">
              <StatusBadge status={d.status} /><PriorityBadge priority={d.priority} /><AttentionBadge attention={d.attention} />
              {d.watch_enabled && <Badge tone="outline"><Eye size={12} />Re-checked every {d.watch_every_days} days</Badge>}
              <span>Owner: {d.owner?.name}</span>
              {d.due_date && <span className="row"><CalendarClock size={13} />Due {fmtDate(d.due_date)}</span>}
              <span>Updated {timeAgo(d.updated_at)}</span>
              {(d.tags || []).map((t) => <Badge key={t} tone="outline">{t}</Badge>)}
            </div>
          </div>
          <div className="row-wrap">
            <Button icon={Users} onClick={() => setModal('people')}>{d.members.length}</Button>
            {a.canRun && d.plan_confirmed_at && !['pending_review', 'reviewed', 'archived'].includes(d.status) && !liveRun && <Button icon={Play} busy={busy} onClick={startRun}>Run again</Button>}
            {d.current_brief_version > 0 && a.canExport && (
              <Dropdown trigger={({ toggle }) => <Button icon={Download} onClick={toggle}>Download</Button>}>
                <button onClick={() => exportIt('pdf')}><FileText size={15} />Brief (PDF)</button>
                <button onClick={() => exportIt('docx')}><FileText size={15} />Brief (Word, editable)</button>
                <button onClick={() => exportIt('json')}><ScrollText size={15} />Complete investigation record</button>
              </Dropdown>
            )}
            <Dropdown trigger={({ toggle }) => <Button icon={MoreHorizontal} onClick={toggle} aria-label="More actions" />}>
              {(a.canEdit || a.canAssign) && <button onClick={() => setModal('details')}><Pencil size={15} />Edit details</button>}
              <button onClick={() => run(async () => { const r = await api.post(`/investigations/${id}/duplicate`); nav(`/investigations/${r.id}`); }, 'Copy created')}><Copy size={15} />Duplicate</button>
              <button onClick={() => nav(`/investigations/compare?ids=${id}`)}><BarChart3 size={15} />Compare with another</button>
              {['reviewed', 'archived', 'pending_review'].includes(d.status) && <button onClick={() => setModal('reopen')}><RotateCcw size={15} />Reopen</button>}
              {a.canArchive && d.status !== 'archived' && <><div className="sep" /><button onClick={() => setModal('archive')}><Archive size={15} />Archive</button></>}
            </Dropdown>
          </div>
        </div>

        {liveRun && <div style={{ marginBottom: 16 }}><Progress inv={d} runId={liveRun} onDone={onRunDone} canCancel={a.canRun} /></div>}
        {!liveRun && d.run_state === 'failed' && <div style={{ marginBottom: 16 }}><Alert tone="danger" title="The last run did not finish" action={a.canRun && <Button size="sm" onClick={startRun}>Run again</Button>}>Everything gathered before the problem was kept. Running again usually resolves it.</Alert></div>}
        {d.status === 'pending_review' && !a.canReview && <div style={{ marginBottom: 16 }}><Alert tone="info">Waiting for review. The brief cannot be changed until the reviewer decides, or someone reopens it.</Alert></div>}
        {d.status === 'pending_review' && a.canReview && tab !== 'review' && <div style={{ marginBottom: 16 }}><Alert tone="warn" title="Your review is requested" action={<Button size="sm" variant="primary" onClick={() => setTab('review')}>Review now</Button>}>Read the brief, check the sources, then record your decision.</Alert></div>}

        {needsPlan ? (
          <>
            <div style={{ marginBottom: 14 }}><h2>Check the plan</h2><p className="muted small" style={{ marginTop: 3 }}>This is how your question was understood. Adjust anything that is not right, then confirm.</p></div>
            <PlanPanel inv={d} onChanged={inv.reload} onStarted={(rid) => { setLiveRun(rid); inv.reload(); setTab('brief'); }} />
          </>
        ) : liveRun && !d.current_brief_version ? null : (
          <>
            <Tabs tabs={tabs} value={tab} onChange={setTab} />
            {tab === 'brief' && (brief.loading && !brief.data ? <Loading lines={10} /> : (
              <>{version && <div style={{ marginBottom: 12 }}><Button size="sm" onClick={() => setVersion(null)}>Back to the current version</Button></div>}
                <BriefTab inv={d} brief={brief.data} versionView={!!version && version !== d.current_brief_version} onComment={comment} reload={async () => { await inv.reload(); await brief.reload(); }} />
                {evidence.data && <p className="small muted" style={{ marginTop: 12 }}>{counts.supporting} supporting, {counts.contradicting} contradicting and {counts.inconclusive} inconclusive sources — <button className="btn btn-sm btn-ghost" onClick={() => setTab('evidence')}>see all evidence</button></p>}<div style={{ marginTop: 20 }}><FollowUps inv={d} /></div></>
            ))}
            {tab === 'evidence' && (evidence.loading && !evidence.data ? <Loading /> : <EvidenceTab data={evidence.data} coverage={cases.data?.coverage} />)}
            {tab === 'cases' && (cases.loading && !cases.data ? <Loading /> : <CasesTab data={cases.data} />)}
            {tab === 'review' && <ReviewTab inv={d} brief={brief.data} reload={async () => { await inv.reload(); await brief.reload(); }} anchor={anchor} setAnchor={setAnchor} />}
            {tab === 'history' && <HistoryTab inv={d} reload={inv.reload} onStarted={(rid) => setLiveRun(rid)} onViewVersion={(v) => { setVersion(v); setTab('brief'); }} />}
            {tab === 'plan' && <>
              {d.plan_confirmed_at && <div style={{ marginBottom: 12 }}><Alert tone="info">Changing the plan means running the investigation again. The current brief stays in the history.</Alert></div>}
              <PlanPanel inv={d} onChanged={inv.reload} onStarted={(rid) => { setLiveRun(rid); inv.reload(); setTab('brief'); }} readOnly={['pending_review', 'reviewed', 'archived'].includes(d.status) || !!liveRun} />
              {['pending_review', 'reviewed'].includes(d.status) && <p className="small muted" style={{ marginTop: 10 }}>Reopen the investigation to change its plan.</p>}
            </>}
            {tab === 'activity' && <ActivityTab inv={d} />}
          </>
        )}
      </div>
      <InspectorDrawer refId={inspect} evidence={evMap} metrics={mMap} onClose={() => { setInspect(null); if (sp.get('ref')) setSp((p) => { const n = new URLSearchParams(p); n.delete('ref'); return n; }, { replace: true }); }} onComment={a.canComment ? comment : null} />
      {modal === 'people' && <PeopleModal inv={d} onClose={() => setModal(null)} reload={inv.reload} />}
      {modal === 'details' && <DetailsModal inv={d} onClose={() => setModal(null)} reload={inv.reload} />}
      {modal === 'archive' && <Confirm title="Archive this investigation?" confirmLabel="Archive" tone="danger" onClose={() => setModal(null)} onConfirm={async () => { await api.post(`/investigations/${id}/archive`); await inv.reload(); }}>It will be kept with its full history and can be reopened later. Automatic checks will stop.</Confirm>}
      {modal === 'reopen' && <Confirm title="Reopen this investigation?" confirmLabel="Reopen" needReason reasonLabel="Why is it being reopened?" onClose={() => setModal(null)} onConfirm={async (reason) => { await api.post(`/investigations/${id}/reopen`, { reason }); await inv.reload(); }}>The reviewed version stays in the history. New work creates new versions.</Confirm>}
    </InspectorCtx.Provider>
  );
}

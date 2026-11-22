import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PlusCircle, Search, Bookmark, X, BarChart3 } from 'lucide-react';
import { api, qs } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useLoad, Card, Empty, Loading, ErrorState, StatusBadge, AttentionBadge, PriorityBadge, Button, timeAgo, fmtDate, useAction, Badge, Modal, Field } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

const STATUSES = [['', 'Any status'], ['draft,in_progress,changes_requested', 'Active'], ['pending_review', 'Pending review'], ['changes_requested', 'Changes requested'], ['reviewed', 'Reviewed'], ['archived', 'Archived']];

/** The part of the scope the title doesn't already say: "in India", "2004–2026". */
function scopeParts(scope, title) {
  if (!scope) return [];
  let rest = scope;
  if (title && rest.toLowerCase().startsWith(title.toLowerCase())) rest = rest.slice(title.length);
  return rest.split(/,\s*/).map((p) => p.trim()).filter(Boolean);
}

export default function Investigations() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [q, setQ] = useState(sp.get('q') || '');
  const [selected, setSelected] = useState([]);
  const filters = Object.fromEntries(['status', 'priority', 'owner', 'attention', 'q', 'sort', 'mine', 'watching'].map((k) => [k, sp.get(k) || '']));
  if (filters.status === 'archived') filters.archived = 'true';
  const list = useLoad(`/investigations${qs(filters)}`, [sp.toString()]);
  const anyDue = (list.data || []).some((i) => i.due_date);
  const saved = useLoad('/saved-searches');
  const [run, busy] = useAction();
  const [naming, setNaming] = useState(null);
  const set = (k, v) => setSp((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; });
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < 3 ? [...s, id] : s));
  const active = Object.entries(filters).filter(([k, v]) => v && k !== 'sort' && k !== 'archived');

  return (
    <div className="content">
      <div className="page-head">
        <div><RevealHeading as="h1" text="Investigations" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Everything you have access to in this organisation.</p></div>
        <div className="row">
          {selected.length >= 2 && <Button icon={BarChart3} onClick={() => nav(`/investigations/compare?ids=${selected.join(',')}`)}>Compare {selected.length}</Button>}
          {can('investigation.create') && <Link to="/investigations/new" className="btn btn-primary"><PlusCircle size={16} />New investigation</Link>}
        </div>
      </div>
      <div className="card card-pad" style={{ marginBottom: 14, padding: 12 }}>
        <div className="row-wrap">
          <form className="search" style={{ maxWidth: 320 }} onSubmit={(e) => { e.preventDefault(); set('q', q); }}><Search size={16} /><input placeholder="Medicine, reaction or reference" title="Search by medicine, reaction, title or reference" value={q} onChange={(e) => setQ(e.target.value)} /></form>
          <select className="select" style={{ width: "auto" }} value={filters.status} onChange={(e) => set('status', e.target.value)}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select className="select" style={{ width: "auto" }} value={filters.priority} onChange={(e) => set('priority', e.target.value)}><option value="">Any priority</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select>
          <select className="select" style={{ width: "auto" }} value={filters.owner === 'me' ? 'me' : filters.mine ? 'mine' : ''} onChange={(e) => { set('owner', e.target.value === 'me' ? 'me' : ''); set('mine', e.target.value === 'mine' ? 'true' : ''); }}><option value="">Anyone’s</option><option value="me">Owned by me</option><option value="mine">I am working on</option></select>
          <label className="checkbox"><input type="checkbox" checked={filters.attention === 'high'} onChange={(e) => set('attention', e.target.checked ? 'high' : '')} />Needs attention</label>
          <select className="select" style={{ width: 'auto', minWidth: 170, marginLeft: 'auto' }} value={filters.sort} onChange={(e) => set('sort', e.target.value)}><option value="">Recently updated</option><option value="created">Newest</option><option value="priority">Priority</option><option value="due">Due date</option></select>
        </div>
        {((saved.data || []).length > 0 || active.length > 0) && <div className="row-wrap" style={{ marginTop: 10 }}>
          {(saved.data || []).map((s) => (
            <span key={s.id} className="chip"><Bookmark size={12} /><button onClick={() => setSp(new URLSearchParams(s.filters))}>{s.name}</button><button aria-label="Delete saved view" onClick={() => api.del(`/saved-searches/${s.id}`).then(saved.reload)}><X size={12} /></button></span>
          ))}
          {active.length > 0 && <button className="btn btn-sm btn-ghost" onClick={() => setNaming('')}><Bookmark size={13} />Save this view</button>}
          {active.length > 0 && <button className="btn btn-sm btn-ghost" onClick={() => { setQ(''); setSp(new URLSearchParams()); }}>Clear filters</button>}
        </div>}
      </div>
      {list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : list.loading && !list.data ? <Loading lines={8} /> : !list.data.length ? (
        <Card><Empty title={active.length ? 'Nothing matches these filters' : 'No investigations yet'} art={active.length ? null : 'empty-investigations'} action={can('investigation.create') && !active.length && <Link className="btn btn-primary" to="/investigations/new">Start one</Link>} /></Card>
      ) : (
        <Card pad={false}>
          <div className="table-wrap"><table className="table inv-table">
            <thead><tr><th style={{ width: 30 }}><span className="sr-only">Select</span></th><th>Investigation</th><th>Status</th><th>Assessment</th><th>Owner</th>{anyDue && <th>Due</th>}<th>Updated</th></tr></thead>
            <tbody>{list.data.map((i) => (
              <tr key={i.id} className="clickable" onClick={() => nav(`/investigations/${i.id}`)}>
                <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${i.ref} to compare`} checked={selected.includes(i.id)} onChange={() => toggle(i.id)} /></td>
                <td><div style={{ fontWeight: 550 }}>{i.title}</div><div className="inv-row-meta"><span className="meta-line"><span>{i.ref}</span>{scopeParts(i.scope, i.title).map((p) => <span key={p}>{p}</span>)}</span><AttentionBadge attention={i.attention} /><PriorityBadge priority={i.priority} />{i.watch_enabled && <Badge tone="outline">Watched</Badge>}</div></td>
                <td><StatusBadge status={i.status} />{i.run_state === 'running' && <div className="tiny muted">Running…</div>}</td>
                <td className="small">{i.assessment || <span className="muted">—</span>}</td>
                <td className="small nowrap">{i.owner_name}{i.team_name && <div className="tiny muted">{i.team_name}</div>}</td>
                {anyDue && <td className="small nowrap">{i.due_date ? fmtDate(i.due_date) : '—'}</td>}
                <td className="small muted nowrap">{timeAgo(i.updated_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </Card>
      )}
      {naming !== null && (
        <Modal title="Save this view" onClose={() => setNaming(null)} footer={<><Button onClick={() => setNaming(null)}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={naming.trim().length < 2} onClick={() => run(async () => { await api.post('/saved-searches', { name: naming.trim(), filters: Object.fromEntries(active) }); setNaming(null); saved.reload(); }, 'View saved')}>Save</Button></>}>
          <Field label="Name" hint="Saved views appear above the list, for you only."><input className="input" value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="e.g. My urgent reviews" /></Field>
        </Modal>
      )}
      {selected.length > 0 && <p className="small muted" style={{ marginTop: 8 }}>{selected.length} selected for comparison (up to 3).</p>}
    </div>
  );
}

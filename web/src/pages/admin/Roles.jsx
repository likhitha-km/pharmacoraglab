import React, { useState } from 'react';
import { Plus, Check, Minus, Pencil, Trash2 } from 'lucide-react';
import { api } from '../../api.js';
import { useLoad, Card, Loading, Badge, Button, Modal, Field, useAction } from '../../components/ui.jsx';
import RevealHeading from '../../components/motion/RevealHeading.jsx';

const GROUPS = [
  ['Investigations', ['investigation.create', 'investigation.edit', 'investigation.view_all', 'investigation.assign', 'investigation.archive', 'watch.manage', 'comment.create']],
  ['Review and reports', ['review.perform', 'report.approve', 'report.export']],
  ['Data', ['data.view', 'data.upload', 'data.manage']],
  ['Organisation', ['members.manage', 'roles.manage', 'teams.manage', 'org.settings', 'audit.view', 'usage.view']],
];
const SCOPE = { organisation: 'Whole organisation', team: 'Their teams', assigned: 'Investigations they are added to' };

function RoleEditor({ role, labels, onClose, onSaved }) {
  const [f, setF] = useState({ name: role?.name || '', description: role?.description || '', permissions: role?.permissions || [], scope: role?.scope || 'assigned' });
  const [run, busy] = useAction();
  const toggle = (p) => setF({ ...f, permissions: f.permissions.includes(p) ? f.permissions.filter((x) => x !== p) : [...f.permissions, p] });
  return (
    <Modal size="lg" title={role ? `Edit “${role.name}”` : 'Create a custom role'} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" busy={busy} disabled={f.name.length < 2} onClick={() => run(async () => { if (role) await api.patch(`/org/roles/${role.id}`, f); else await api.post('/org/roles', f); onSaved(); onClose(); }, 'Role saved')}>Save role</Button></>}>
      <div className="stack">
        <div className="grid grid-2">
          <Field label="Role name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Literature reviewer" /></Field>
          <Field label="Can see"><select className="select" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>{Object.entries(SCOPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        </div>
        <Field label="Description"><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {GROUPS.map(([g, ps]) => (
          <div key={g}><h4 style={{ marginBottom: 6 }}>{g}</h4><div className="grid grid-2">{ps.map((p) => <label key={p} className="checkbox"><input type="checkbox" checked={f.permissions.includes(p)} onChange={() => toggle(p)} />{labels[p]}</label>)}</div></div>
        ))}
        <p className="tiny muted">You can only grant abilities you hold yourself. Every change to a role is recorded in the activity log.</p>
      </div>
    </Modal>
  );
}

export default function Roles() {
  const { data, loading, reload } = useLoad('/org/roles');
  const [edit, setEdit] = useState(null);
  const [run] = useAction();
  if (loading && !data) return <div className="content"><Loading /></div>;
  const roles = data.roles;
  return (
    <div className="content">
      <div className="page-head"><div><RevealHeading as="h1" text="Roles & access" /><p data-reveal="fade" style={{ '--d': '220ms' }}>What each role can do. PharmacoRAG checks permission for every action — hiding a button is never the only protection.</p></div>
        <Button variant="primary" icon={Plus} onClick={() => setEdit('new')}>Custom role</Button></div>
      <Card pad={false}>
        <div className="table-wrap"><table className="table">
          <thead><tr><th style={{ minWidth: 260 }}>Ability</th>{roles.map((r) => (
            <th key={r.id} style={{ textAlign: 'center', minWidth: 110, whiteSpace: 'normal' }}>
              {r.name}<div className="tiny" style={{ fontWeight: 400 }}>{r.members} member{r.members === 1 ? '' : 's'}</div>
              {!r.is_system && <div className="row" style={{ justifyContent: 'center' }}><Button size="sm" variant="ghost" icon={Pencil} aria-label="Edit role" onClick={() => setEdit(r)} /><Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete role" onClick={() => run(async () => { await api.del(`/org/roles/${r.id}`); reload(); }, 'Role deleted')} /></div>}
            </th>
          ))}</tr></thead>
          <tbody>
            <tr><td className="small muted">Can see</td>{roles.map((r) => <td key={r.id} className="tiny" style={{ textAlign: 'center' }}>{SCOPE[r.scope]}</td>)}</tr>
            {GROUPS.map(([g, ps]) => (
              <React.Fragment key={g}>
                <tr><td colSpan={roles.length + 1} style={{ background: 'var(--surface-2)', fontWeight: 600, fontSize: 12 }}>{g}</td></tr>
                {ps.map((p) => (
                  <tr key={p}><td className="small">{data.permissions[p]}</td>{roles.map((r) => (
                    <td key={r.id} style={{ textAlign: 'center' }}>{r.permissions.includes(p) ? <Check size={16} style={{ color: 'var(--ok)' }} aria-label="Yes" /> : <Minus size={14} style={{ color: 'var(--border-strong)' }} aria-label="No" />}</td>
                  ))}</tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table></div>
      </Card>
      <div className="stack-sm" style={{ marginTop: 14 }}>
        <p className="small muted">Approval is kept separate from authorship: the owner of an investigation can never approve it themselves.</p>
        <p className="small muted">Roles: {roles.filter((r) => r.is_system).map((r) => <Badge key={r.id} tone="outline">{r.name}</Badge>)}</p>
      </div>
      {edit && <RoleEditor role={edit === 'new' ? null : edit} labels={data.permissions} onClose={() => setEdit(null)} onSaved={reload} />}
    </div>
  );
}

import React, { useState } from 'react';
import { UserPlus, Copy, Users, Plus, X, Link2 } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useLoad, Card, Loading, Badge, Button, Modal, Field, Tabs, Alert, Confirm, useAction, useToast, fmtDate, timeAgo, Avatar, Empty } from '../../components/ui.jsx';
import RevealHeading from '../../components/motion/RevealHeading.jsx';

function LinkBox({ link, note }) {
  const toast = useToast();
  return (
    <div className="stack-sm">
      <Alert tone="ok">{note}</Alert>
      <div className="row"><input className="input mono" readOnly value={link} onFocus={(e) => e.target.select()} /><Button icon={Copy} onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link copied'))}>Copy</Button></div>
      <p className="tiny muted">Send this link to the person securely (for example by your work email). It can be used once.</p>
    </div>
  );
}

function InviteModal({ roles, teams, onClose, onDone }) {
  const [f, setF] = useState({ email: '', roleId: roles.find((r) => r.key === 'investigator')?.id || '', teamId: '' });
  const [link, setLink] = useState(null);
  const [run, busy] = useAction();
  return (
    <Modal title="Invite someone" onClose={onClose} footer={link ? <Button variant="primary" onClick={onClose}>Done</Button> : <><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!f.email || !f.roleId}
      onClick={() => run(async () => { const r = await api.post('/org/invitations', { ...f, teamId: f.teamId || null }); setLink(r.link); onDone(); })}>Create invitation</Button></>}>
      {link ? <LinkBox link={link} note={`Invitation created for ${f.email}. It expires in 7 days.`} /> : (
        <div className="stack">
          <Field label="Work email"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Role" hint={roles.find((r) => r.id === f.roleId)?.description}><select className="select" value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          {teams.length > 0 && <Field label="Team (optional)"><select className="select" value={f.teamId} onChange={(e) => setF({ ...f, teamId: e.target.value })}><option value="">No team</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>}
        </div>
      )}
    </Modal>
  );
}

function TeamsPanel({ teams, people, reload, canManage }) {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState({});
  const [run, busy] = useAction();
  return (
    <div className="stack stack-lg">
      {canManage && <Card><form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.post('/org/teams', { name }); setName(''); reload(); }, 'Team created'); }}>
        <input className="input" placeholder="New team name, e.g. Oncology safety" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 360 }} /><Button type="submit" icon={Plus} busy={busy} disabled={name.length < 2}>Create team</Button></form></Card>}
      {!teams.length && <Card><Empty icon={Users} title="No teams yet">Teams let you share investigations with a group and scope work by department or region.</Empty></Card>}
      {teams.map((t) => (
        <Card key={t.id} title={t.name} actions={canManage && <Button size="sm" variant="ghost" onClick={() => run(async () => { await api.del(`/org/teams/${t.id}`); reload(); }, 'Team deleted')}>Delete</Button>}>
          <div className="row-wrap">
            {t.members.map((m) => <span key={m.id} className="chip">{m.name}{canManage && <button aria-label={`Remove ${m.name}`} onClick={() => run(async () => { await api.del(`/org/teams/${t.id}/members/${m.id}`); reload(); })}><X size={12} /></button>}</span>)}
            {!t.members.length && <span className="small muted">No members.</span>}
          </div>
          {canManage && <div className="row" style={{ marginTop: 10 }}>
            <select className="select" style={{ maxWidth: 280 }} value={adding[t.id] || ''} onChange={(e) => setAdding({ ...adding, [t.id]: e.target.value })}><option value="">Add a member…</option>{people.filter((p) => !t.members.some((m) => m.id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <Button size="sm" disabled={!adding[t.id]} busy={busy} onClick={() => run(async () => { await api.post(`/org/teams/${t.id}/members`, { userId: adding[t.id] }); setAdding({ ...adding, [t.id]: '' }); reload(); })}>Add</Button>
          </div>}
        </Card>
      ))}
    </div>
  );
}

export default function Members() {
  const { can, user } = useAuth();
  const canMembers = can('members.manage');
  const [tab, setTab] = useState(canMembers ? 'members' : 'teams');
  const members = useLoad(canMembers ? '/org/members' : null);
  const invites = useLoad(canMembers ? '/org/invitations' : null);
  const roles = useLoad('/org/roles');
  const teams = useLoad('/org/teams');
  const people = useLoad('/org/people');
  const [invite, setInvite] = useState(false);
  const [resetLink, setResetLink] = useState(null);
  const [deact, setDeact] = useState(null);
  const [run] = useAction();
  const roleList = roles.data?.roles || [];
  return (
    <div className="content">
      <div className="page-head"><div><RevealHeading as="h1" text="People & teams" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Who has access to this organisation, and what they can do.</p></div>
        {canMembers && <Button variant="primary" icon={UserPlus} onClick={() => setInvite(true)}>Invite someone</Button>}</div>
      <Tabs value={tab} onChange={setTab} tabs={[...(canMembers ? [{ key: 'members', label: 'Members', count: members.data?.filter((m) => m.status === 'active').length }, { key: 'invites', label: 'Invitations', count: invites.data?.filter((i) => !i.accepted_at && !i.revoked_at && new Date(i.expires_at) > new Date()).length }] : []), { key: 'teams', label: 'Teams', count: teams.data?.length }]} />
      {tab === 'members' && (members.loading && !members.data ? <Loading /> : (
        <Card pad={false}><div className="table-wrap"><table className="table">
          <thead><tr><th>Person</th><th>Role</th><th>Teams</th><th>Two-step</th><th>Last sign-in</th><th></th></tr></thead>
          <tbody>{(members.data || []).map((m) => (
            <tr key={m.id} style={{ opacity: m.status === 'active' ? 1 : 0.55 }}>
              <td><div className="row"><Avatar name={m.name} /><div><b>{m.name}</b>{m.id === user.id && <span className="tiny muted"> (you)</span>}<div className="tiny muted">{m.email}</div></div></div></td>
              <td><select className="select" style={{ minWidth: 210 }} value={m.role_id} disabled={m.status !== 'active'} onChange={(e) => run(async () => { await api.patch(`/org/members/${m.id}`, { roleId: e.target.value }); members.reload(); }, 'Role changed')}>{roleList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
              <td className="small">{m.teams.join(', ') || '—'}</td>
              <td>{m.mfa_enabled ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>}</td>
              <td className="small muted">{m.last_login_at ? timeAgo(m.last_login_at) : 'Never'}</td>
              <td className="nowrap">{m.id !== user.id && <>
                <Button size="sm" variant="ghost" icon={Link2} onClick={() => run(async () => setResetLink({ ...(await api.post(`/org/members/${m.id}/reset-link`)), email: m.email }))}>Reset link</Button>
                {m.status === 'active' ? <Button size="sm" variant="ghost" onClick={() => setDeact(m)}>Deactivate</Button> : <Button size="sm" variant="ghost" onClick={() => run(async () => { await api.patch(`/org/members/${m.id}`, { status: 'active' }); members.reload(); }, 'Reactivated')}>Reactivate</Button>}
              </>}</td>
            </tr>
          ))}</tbody>
        </table></div></Card>
      ))}
      {tab === 'invites' && (
        <Card pad={false}>{!(invites.data || []).length ? <Empty title="No invitations" /> : <div className="table-wrap"><table className="table">
          <thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Invited</th><th></th></tr></thead>
          <tbody>{invites.data.map((i) => {
            const st = i.accepted_at ? ['Joined', 'ok'] : i.revoked_at ? ['Withdrawn', ''] : new Date(i.expires_at) < new Date() ? ['Expired', ''] : ['Waiting', 'warn'];
            return <tr key={i.id}><td>{i.email}</td><td className="small">{i.role}{i.team ? ` · ${i.team}` : ''}</td><td><Badge tone={st[1]}>{st[0]}</Badge></td><td className="small muted">{fmtDate(i.created_at)} by {i.invited_by}</td>
              <td>{st[0] === 'Waiting' && <Button size="sm" variant="ghost" onClick={() => run(async () => { await api.del(`/org/invitations/${i.id}`); invites.reload(); }, 'Invitation withdrawn')}>Withdraw</Button>}</td></tr>;
          })}</tbody></table></div>}
        </Card>
      )}
      {tab === 'teams' && <TeamsPanel teams={teams.data || []} people={people.data || []} reload={teams.reload} canManage={can('teams.manage')} />}
      {invite && <InviteModal roles={roleList} teams={teams.data || []} onClose={() => setInvite(false)} onDone={invites.reload} />}
      {resetLink && <Modal title="Password reset link" onClose={() => setResetLink(null)} footer={<Button variant="primary" onClick={() => setResetLink(null)}>Done</Button>}><LinkBox link={resetLink.link} note={`Reset link for ${resetLink.email}. It expires in 24 hours.`} /></Modal>}
      {deact && <Confirm title={`Deactivate ${deact.name}?`} confirmLabel="Deactivate" tone="danger" onClose={() => setDeact(null)} onConfirm={async () => { await api.patch(`/org/members/${deact.id}`, { status: 'deactivated' }); members.reload(); }}>They will be signed out immediately and lose access to this organisation. Their past work and history are kept.</Confirm>}
    </div>
  );
}

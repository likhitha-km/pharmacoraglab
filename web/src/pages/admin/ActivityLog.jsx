import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Download, Search, Lock } from 'lucide-react';
import { api, qs } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Card, Loading, Button, Alert, useAction, useToast, fmtDateTime } from '../../components/ui.jsx';
import RevealHeading from '../../components/motion/RevealHeading.jsx';

/* Role-based: people with "View the organisation activity log" see every entry in the
   organisation; everyone else sees their own activity and activity on what they can open. */
const ALL_TYPES = [['', 'Everything'], ['investigation', 'Investigations'], ['user', 'Sign-ins and accounts'], ['role', 'Roles'], ['team', 'Teams'],
  ['dataset', 'Case data'], ['document', 'Documents'], ['report', 'Reports'], ['agent_token', 'Agent access'], ['organisation', 'Organisation']];
const PERSONAL_TYPES = ['', 'investigation', 'user', 'dataset', 'report', 'agent_token'];
const PAGE = 100;

export default function ActivityLog() {
  const { can } = useAuth();
  const toast = useToast();
  const full = can('audit.view');
  const types = full ? ALL_TYPES : ALL_TYPES.filter(([k]) => PERSONAL_TYPES.includes(k)).map(([k, l]) => [k, k === 'user' ? 'My sign-ins and account' : l]);
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [check, setCheck] = useState(null);
  const [run, busy] = useAction();
  const req = useRef(0);

  const load = useCallback(async (before) => {
    const id = ++req.current;
    const page = await api.get(`/org/audit${qs({ type, q: term, limit: PAGE, before })}`);
    if (id !== req.current) return;
    setRows((r) => (before ? [...(r || []), ...page] : page));
    setMore(page.length === PAGE);
  }, [type, term]);
  useEffect(() => { setRows(null); load().catch((e) => toast(e.message, 'error')); }, [load, toast]);
  const older = async () => { setLoadingMore(true); try { await load(rows[rows.length - 1].seq); } catch (e) { toast(e.message, 'error'); } finally { setLoadingMore(false); } };

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <RevealHeading as="h1" text={full ? 'Activity log' : 'Your activity'} />
          <p data-reveal="fade" style={{ '--d': '220ms' }}>
            {full
              ? 'Every action in this organisation: who did what, and when. Entries cannot be edited or deleted.'
              : 'What you did, and what happened on the investigations and data you can open. Entries cannot be edited or deleted.'}
          </p>
        </div>
        <div className="row">
          {full && <Button icon={ShieldCheck} busy={busy} onClick={() => run(async () => setCheck(await api.get('/org/audit/verify')))}>Check integrity</Button>}
          {(full || can('report.export')) && <Button icon={Download} onClick={() => run(() => api.download(`/org/audit/export${qs({ type, q: term })}`), 'Download started')}>Download</Button>}
        </div>
      </div>
      {!full && (
        <p className="small muted" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '-6px 0 14px' }}>
          <Lock size={14} />The full organisation log is for roles with activity-log access, such as organisation admins, safety leads and auditors.
        </p>
      )}
      {check && <div style={{ marginBottom: 14 }}><Alert tone={check.intact ? 'ok' : 'danger'} title={check.intact ? 'The log is intact' : 'The log has been altered'}>{check.intact ? `All ${check.checked.toLocaleString()} entries of this organisation are linked correctly; nothing has been changed or removed.` : `A break was found at entry ${check.brokenAt}. Contact your platform administrator.`}</Alert></div>}
      <div className="row-wrap" style={{ marginBottom: 12 }}>
        <form className="search" style={{ maxWidth: 320 }} onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }} role="search">
          <Search size={16} /><input placeholder={full ? 'Search the whole log' : 'Search your activity'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the activity log" />
        </form>
        <select className="select" style={{ width: 'auto', minWidth: 220 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Kind of activity">{types.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {term && <Button size="sm" variant="ghost" onClick={() => { setQ(''); setTerm(''); }}>Clear search</Button>}
      </div>
      {!rows ? <Loading lines={10} /> : rows.length === 0 ? (
        <div className="card card-pad"><p className="small muted" style={{ margin: 0 }}>{term || type ? 'Nothing matches this search.' : 'No activity yet.'}</p></div>
      ) : (
        <>
          <Card pad={false}><div className="table-wrap"><table className="table">
            <thead><tr><th>When</th><th>Who</th><th>What happened</th>{full && <th>Address</th>}</tr></thead>
            <tbody>{rows.map((a) => (
              <tr key={a.seq}>
                <td className="small nowrap muted">{fmtDateTime(a.created_at)}</td>
                <td className="small">{a.mine ? 'You' : (a.actor_name || 'Automatic')}<div className="tiny muted">{a.actor_email}</div></td>
                <td className="small">{a.object_type === 'investigation' && a.object_id ? <Link to={`/investigations/${a.object_id}`}>{a.summary}</Link> : a.summary}</td>
                {full && <td className="tiny muted nowrap">{a.ip || '—'}</td>}
              </tr>
            ))}</tbody>
          </table></div></Card>
          {more && <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}><Button busy={loadingMore} onClick={older}>Load older entries</Button></div>}
        </>
      )}
    </div>
  );
}

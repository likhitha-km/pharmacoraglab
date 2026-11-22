import React, { useState } from 'react';
import { ShieldCheck, Download, Search } from 'lucide-react';
import { api, qs } from '../../api.js';
import { useLoad, Card, Loading, Button, Alert, useAction, fmtDateTime } from '../../components/ui.jsx';
import RevealHeading from '../../components/motion/RevealHeading.jsx';

const TYPES = [['', 'Everything'], ['investigation', 'Investigations'], ['user', 'Sign-ins and accounts'], ['role', 'Roles'], ['team', 'Teams'], ['dataset', 'Case data'], ['document', 'Documents'], ['organisation', 'Organisation']];

export default function ActivityLog() {
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const log = useLoad(`/org/audit${qs({ type, q: term, limit: 300 })}`, [type, term]);
  const [check, setCheck] = useState(null);
  const [run, busy] = useAction();
  return (
    <div className="content">
      <div className="page-head"><div><RevealHeading as="h1" text="Activity log" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Every action in this organisation — who did what, and when. Entries cannot be edited or deleted.</p></div>
        <div className="row"><Button icon={ShieldCheck} busy={busy} onClick={() => run(async () => setCheck(await api.get('/org/audit/verify')))}>Check integrity</Button><Button icon={Download} onClick={() => run(() => api.download('/org/audit/export'))}>Download</Button></div></div>
      {check && <div style={{ marginBottom: 14 }}><Alert tone={check.intact ? 'ok' : 'danger'} title={check.intact ? 'The log is intact' : 'The log has been altered'}>{check.intact ? `All ${check.checked.toLocaleString()} entries are linked correctly; nothing has been changed or removed.` : `A break was found at entry ${check.brokenAt}. Contact your platform administrator.`}</Alert></div>}
      <div className="row-wrap" style={{ marginBottom: 12 }}>
        <form className="search" style={{ maxWidth: 320 }} onSubmit={(e) => { e.preventDefault(); setTerm(q); }}><Search size={16} /><input placeholder="Search the log" value={q} onChange={(e) => setQ(e.target.value)} /></form>
        <select className="select" style={{ width: "auto", minWidth: 220 }} value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </div>
      {log.loading && !log.data ? <Loading lines={10} /> : (
        <Card pad={false}><div className="table-wrap"><table className="table">
          <thead><tr><th>When</th><th>Who</th><th>What happened</th></tr></thead>
          <tbody>{(log.data || []).map((a) => (
            <tr key={a.seq}><td className="small nowrap muted">{fmtDateTime(a.created_at)}</td><td className="small">{a.actor_name || 'Automatic'}<div className="tiny muted">{a.actor_email}</div></td><td className="small">{a.summary}</td></tr>
          ))}</tbody>
        </table></div></Card>
      )}
    </div>
  );
}

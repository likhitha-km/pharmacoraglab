import React, { useState } from 'react';
import { ShieldCheck, KeyRound, Monitor } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Alert, Badge, Button, Card, Field, useAction, useLoad, timeAgo } from '../components/ui.jsx';

export default function Account() {
  const { user, refresh } = useAuth();
  const sessions = useLoad('/auth/sessions');
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [mfa, setMfa] = useState(null);
  const [code, setCode] = useState('');
  const [disablePw, setDisablePw] = useState('');
  const [run, busy] = useAction();
  return (
    <div className="content" style={{ maxWidth: 860 }}>
      <div className="page-head"><div><h1>Your account</h1><p>{user.email}</p></div></div>
      <div className="stack" style={{ gap: 16 }}>
        <Card title="Profile">
          <div className="row" style={{ alignItems: 'flex-end' }}><Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button busy={busy} onClick={() => run(async () => { await api.patch('/auth/profile', { name }); await refresh(); }, 'Saved')}>Save</Button></div>
        </Card>
        <Card title={<span className="row"><KeyRound size={16} />Password</span>}>
          <div className="grid grid-2">
            <Field label="Current password"><input type="password" className="input" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
            <Field label="New password" hint="At least 10 characters, letters and numbers. Other devices will be signed out."><input type="password" className="input" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          </div>
          <div style={{ marginTop: 10 }}><Button busy={busy} disabled={!pw.current || !pw.next} onClick={() => run(async () => { await api.post('/auth/password', pw); setPw({ current: '', next: '' }); sessions.reload(); }, 'Password changed')}>Change password</Button></div>
        </Card>
        <Card title={<span className="row"><ShieldCheck size={16} />Two-step sign-in</span>} actions={user.mfaEnabled ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>}>
          {user.mfaEnabled ? (
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <Field label="Confirm your password to turn it off"><input type="password" className="input" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} /></Field>
              <Button variant="danger" busy={busy} disabled={!disablePw} onClick={() => run(async () => { await api.post('/auth/mfa/disable', { password: disablePw }); setDisablePw(''); await refresh(); }, 'Two-step sign-in turned off')}>Turn off</Button>
            </div>
          ) : !mfa ? (
            <div className="stack-sm"><p className="small muted">Ask for a 6-digit code from an authenticator app (such as Google Authenticator or Microsoft Authenticator) each time you sign in.</p>
              <div><Button variant="primary" busy={busy} onClick={() => run(async () => setMfa(await api.post('/auth/mfa/setup')))}>Set up</Button></div></div>
          ) : (
            <div className="row" style={{ alignItems: 'flex-start', gap: 20, flexWrap: 'wrap' }}>
              <img src={mfa.qr} alt="Scan this code with your authenticator app" width="170" height="170" style={{ borderRadius: 8, background: '#fff' }} />
              <div className="stack-sm" style={{ flex: 1, minWidth: 240 }}>
                <p className="small">1. Scan the code with your authenticator app (or enter <span className="mono">{mfa.secret}</span>).</p>
                <p className="small">2. Enter the 6-digit code it shows.</p>
                <div className="row"><input className="input" style={{ maxWidth: 140 }} inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} />
                  <Button variant="primary" busy={busy} disabled={code.length < 6} onClick={() => run(async () => { await api.post('/auth/mfa/enable', { code }); setMfa(null); setCode(''); await refresh(); }, 'Two-step sign-in is on')}>Turn on</Button></div>
              </div>
            </div>
          )}
        </Card>
        <Card title={<span className="row"><Monitor size={16} />Where you are signed in</span>} pad={false}>
          {(sessions.data || []).map((s) => (
            <div key={s.id} className="spread" style={{ padding: '10px 18px', borderBottom: '1px solid var(--border)' }}>
              <div className="small"><div className="truncate" style={{ maxWidth: 520 }}>{s.user_agent || 'Unknown device'}</div><div className="tiny muted">Last active {timeAgo(s.last_seen_at)} · {s.ip}</div></div>
              {s.current ? <Badge tone="accent">This device</Badge> : <Button size="sm" onClick={() => api.del(`/auth/sessions/${s.id}`).then(sessions.reload)}>Sign out</Button>}
            </div>
          ))}
        </Card>
        <Alert tone="info">Your role and access are managed by your organisation’s administrator.</Alert>
      </div>
    </div>
  );
}

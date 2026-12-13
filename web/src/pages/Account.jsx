import React, { useState } from 'react';
import { ShieldCheck, KeyRound, Monitor, Bell, IdCard } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Alert, Badge, Button, Card, Field, useAction, useLoad, timeAgo } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';
import AgentAccess from '../components/AgentAccess.jsx';

const KINDS = [
  ['assignment', 'When I am added to an investigation or made its owner'],
  ['review', 'When a brief is sent to me for review, or a decision is made on mine'],
  ['comment', 'When someone comments on an investigation I am part of'],
  ['mention', 'When someone mentions me'],
  ['watch', 'When an automatic re-check finds new information'],
  ['reminder', 'Reminders when an investigation is due or overdue'],
];

/** Which in-app notifications this person receives. Everything is on until switched off. */
function NotificationPrefs() {
  const { user, refresh } = useAuth();
  const [prefs, setPrefs] = useState(() => ({ ...(user.preferences?.notifications || {}) }));
  const [run] = useAction();
  const toggle = (k, on) => {
    const next = { ...prefs, [k]: on };
    setPrefs(next);
    run(async () => { await api.patch('/auth/profile', { preferences: { notifications: next } }); await refresh(); }, 'Notification settings saved');
  };
  return (
    <Card icon={Bell} title="Notifications">
      <p className="small muted" style={{ marginBottom: 10 }}>Choose what appears in your notifications. Reminders are sent at most once a day.</p>
      <div className="stack-sm">{KINDS.map(([k, label]) => (
        <label key={k} className="checkbox pref-row"><input type="checkbox" checked={prefs[k] !== false} onChange={(e) => toggle(k, e.target.checked)} />{label}</label>
      ))}</div>
    </Card>
  );
}

/** "Mozilla/5.0 (Macintosh…) … Chrome/131…" → "Chrome on Mac". */
function deviceName(ua) {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|node|python|undici/i.test(ua) ? 'A script or tool' : 'A browser';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : null;
  return os ? `${browser} on ${os}` : browser;
}

export default function Account() {
  const { user, org, refresh } = useAuth();
  const sessions = useLoad('/auth/sessions');
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [mfa, setMfa] = useState(null);
  const [allSessions, setAllSessions] = useState(false);
  const [code, setCode] = useState('');
  const [disablePw, setDisablePw] = useState('');
  const [run, busy] = useAction();
  return (
    <div className="content" style={{ maxWidth: 860 }}>
      <div className="page-head"><div><RevealHeading as="h1" text="Your account" /><p data-reveal="fade" style={{ '--d': '220ms' }}>{user.email}</p></div></div>
      <div className="stack stack-lg">
        <Card icon={IdCard} title="Profile">
          <div className="row" style={{ alignItems: 'flex-end' }}><Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button busy={busy} onClick={() => run(async () => { await api.patch('/auth/profile', { name }); await refresh(); }, 'Saved')}>Save</Button></div>
        </Card>
        <Card icon={KeyRound} title="Password">
          <div className="grid grid-2">
            <Field label="Current password"><input type="password" className="input" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
            <Field label="New password" hint="At least 10 characters, letters and numbers. Other devices will be signed out."><input type="password" className="input" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          </div>
          <div style={{ marginTop: 10 }}><Button busy={busy} disabled={!pw.current || !pw.next} onClick={() => run(async () => { await api.post('/auth/password', pw); setPw({ current: '', next: '' }); sessions.reload(); }, 'Password changed')}>Change password</Button></div>
        </Card>
        <Card icon={ShieldCheck} title="Two-step sign-in" actions={user.mfaEnabled ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>}>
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
        <NotificationPrefs />
        {org && <AgentAccess />}
        <Card icon={Monitor} title="Where you are signed in" pad={false}>
          {(() => { const others = (sessions.data || []).filter((s) => !s.current).length; return others > 0 && (
            <div className="spread" style={{ padding: '12px 18px', borderBottom: '1px solid var(--border)' }}>
              <span className="small muted">{others === 1 ? 'Signed in on 1 other device or browser.' : `Signed in on ${others} other devices or browsers.`}</span>
              <Button size="sm" busy={busy} onClick={() => run(async () => { await api.del('/auth/sessions'); await sessions.reload(); setAllSessions(false); }, 'Signed out everywhere else')}>Sign out everywhere else</Button>
            </div>); })()}
          {(sessions.data || []).slice(0, allSessions ? undefined : 5).map((s) => (
            <div key={s.id} className="spread" style={{ padding: '10px 18px', borderBottom: '1px solid var(--border)' }}>
              <div className="small"><div className="truncate" style={{ maxWidth: 520 }} title={s.user_agent || undefined}>{deviceName(s.user_agent)}</div><div className="tiny muted">Last active {timeAgo(s.last_seen_at)} · {s.ip}</div></div>
              {s.current ? <Badge tone="accent">This device</Badge> : <Button size="sm" onClick={() => api.del(`/auth/sessions/${s.id}`).then(sessions.reload)}>Sign out</Button>}
            </div>
          ))}
          {!allSessions && (sessions.data || []).length > 5 && <div style={{ padding: '10px 18px' }}><button className="link-btn small" onClick={() => setAllSessions(true)}>Show all {sessions.data.length}</button></div>}
        </Card>
        <Alert tone="info">Your role and access are managed by your organisation’s administrator.</Alert>
      </div>
    </div>
  );
}

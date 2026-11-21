import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Quote, Scale, History, Shield } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import { Alert, Button, Field } from '../components/ui.jsx';

function Side() {
  return (
    <div className="auth-side">
      <div className="row" style={{ gap: 12 }}>
        <span className="navbar-logo" style={{ background: 'rgba(255,255,255,.18)' }}><Shield size={20} strokeWidth={2.5} /></span>
        <span className="navbar-brand-name" style={{ color: '#fff' }}>Pharmaco<span style={{ color: '#CFF3F2' }}>RAG</span></span>
      </div>
      <div>
        <h2>Drug safety answers you can defend.</h2>
        <ul style={{ listStyle: 'none', padding: 0, marginTop: 24, maxWidth: 440 }}>
          <li className="row" style={{ alignItems: 'flex-start' }}><Quote size={18} style={{ flex: 'none', marginTop: 3 }} /><span><b style={{ color: '#fff' }}>Every statement traced to its source.</b> Click any sentence to see the exact passage or calculation behind it.</span></li>
          <li className="row" style={{ alignItems: 'flex-start' }}><Scale size={18} style={{ flex: 'none', marginTop: 3 }} /><span><b style={{ color: '#fff' }}>Disagreement shown, not hidden.</b> Supporting and contradicting evidence side by side.</span></li>
          <li className="row" style={{ alignItems: 'flex-start' }}><History size={18} style={{ flex: 'none', marginTop: 3 }} /><span><b style={{ color: '#fff' }}>Every investigation can be re-run and audited.</b> See exactly what changed since last time.</span></li>
          <li className="row" style={{ alignItems: 'flex-start' }}><CheckCircle2 size={18} style={{ flex: 'none', marginTop: 3 }} /><span><b style={{ color: '#fff' }}>People decide.</b> Findings are reviewed and signed off by your experts.</span></li>
        </ul>
      </div>
      <div style={{ fontSize: 12, color: '#9ec5ce' }}>Uses FDA adverse event reports, US product labels, PubMed, Europe PMC, India’s CDSCO/PvPI actions and your own data.</div>
    </div>
  );
}

export function Login() {
  const { login, user } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [f, setF] = useState({ email: '', password: '', code: '' });
  const [needCode, setNeedCode] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState({ allowSignup: true });
  useEffect(() => { api.get('/auth/config').then(setCfg).catch(() => {}); }, []);
  useEffect(() => { if (user) nav(sp.get('next') || '/', { replace: true }); }, [user]); // eslint-disable-line
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await login({ email: f.email, password: f.password, code: needCode ? f.code : undefined }); }
    catch (ex) { if (ex.code === 'mfa_required') setNeedCode(true); else setErr(ex.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="auth-wrap"><Side />
      <div className="auth-form">
        <form className="card card-pad stack" onSubmit={submit} style={{ gap: 14 }}>
          <div><h1>Sign in</h1><p className="muted" style={{ marginTop: 4 }}>Welcome back to your safety workspace.</p></div>
          {err && <Alert tone="danger">{err}</Alert>}
          <Field label="Work email"><input className="input" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          {needCode && <Field label="6-digit code from your authenticator app"><input className="input" inputMode="numeric" autoComplete="one-time-code" autoFocus value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>}
          <Button variant="primary" type="submit" busy={busy}>{needCode ? 'Verify and sign in' : 'Sign in'}</Button>
          <p className="small muted">Forgot your password? Ask your organisation administrator for a reset link.</p>
          {cfg.allowSignup && <p className="small">New to PharmacoRAG? <Link to="/signup">Create an organisation workspace</Link></p>}
        </form>
      </div>
    </div>
  );
}

export function Signup() {
  const { signup } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ name: '', email: '', password: '', organisation: '', industry: '', size: '', region: 'India' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await signup(f); nav('/'); } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return (
    <div className="auth-wrap"><Side />
      <div className="auth-form">
        <form className="card card-pad stack" onSubmit={submit} style={{ gap: 12 }}>
          <div><h1>Create your workspace</h1><p className="muted" style={{ marginTop: 4 }}>You will be the administrator and can invite your team next.</p></div>
          {err && <Alert tone="danger">{err}</Alert>}
          <Field label="Organisation name"><input className="input" required value={f.organisation} onChange={set('organisation')} placeholder="e.g. Sunrise Generics — Drug Safety" /></Field>
          <div className="grid grid-2">
            <Field label="Type of organisation"><select className="select" value={f.industry} onChange={set('industry')}><option value="">Choose…</option><option>Pharmaceutical company</option><option>Contract research / safety services</option><option>Hospital or medical college</option><option>Research institution</option><option>Regulator</option><option>Other</option></select></Field>
            <Field label="Size"><select className="select" value={f.size} onChange={set('size')}><option value="">Choose…</option><option>1–10</option><option>11–50</option><option>51–250</option><option>250+</option></select></Field>
          </div>
          <Field label="Your name"><input className="input" required autoComplete="name" value={f.name} onChange={set('name')} /></Field>
          <Field label="Work email"><input className="input" type="email" required autoComplete="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Password" hint="At least 10 characters, with letters and numbers."><input className="input" type="password" required autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
          <Button variant="primary" type="submit" busy={busy}>Create workspace</Button>
          <p className="small">Already have an account? <Link to="/login">Sign in</Link></p>
        </form>
      </div>
    </div>
  );
}

export function Invite() {
  const { token } = useParams();
  const { setMe } = useAuth();
  const nav = useNavigate();
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [f, setF] = useState({ name: '', password: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/auth/invitations/${token}`).then(setInfo).catch((e) => setErr(e.message)); }, [token]);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { setMe(await api.post(`/auth/invitations/${token}/accept`, f)); nav('/'); } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  const reset = info?.purpose === 'reset';
  return (
    <div className="auth-wrap"><Side />
      <div className="auth-form">
        <form className="card card-pad stack" onSubmit={submit} style={{ gap: 12 }}>
          {!info && !err && <p className="muted">Checking your link…</p>}
          {err && <Alert tone="danger">{err}</Alert>}
          {info && <>
            <div><h1>{reset ? 'Choose a new password' : `Join ${info.organisation}`}</h1>
              <p className="muted" style={{ marginTop: 4 }}>{reset ? `For ${info.email}` : `You have been invited as ${info.role} (${info.email}).`}</p></div>
            {!reset && !info.hasAccount && <Field label="Your name"><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>}
            <Field label={reset ? 'New password' : info.hasAccount ? 'Your existing password' : 'Choose a password'} hint={info.hasAccount && !reset ? 'You already have an account; sign in to accept.' : 'At least 10 characters, with letters and numbers.'}>
              <input className="input" type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            </Field>
            <Button variant="primary" type="submit" busy={busy}>{reset ? 'Save password' : 'Accept invitation'}</Button>
          </>}
        </form>
      </div>
    </div>
  );
}

export function NoOrganisation() {
  const { logout } = useAuth();
  return (
    <div className="auth-form" style={{ minHeight: '100vh' }}>
      <div className="card card-pad stack" style={{ maxWidth: 460 }}>
        <h1>No active workspace</h1>
        <p className="muted">Your account is not currently a member of an active organisation. Ask your administrator for an invitation, or create a new workspace.</p>
        <div className="row"><Link className="btn btn-primary" to="/signup">Create a workspace</Link><Button onClick={logout}>Sign out</Button></div>
      </div>
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import { Quote, Scale, History, ShieldCheck, UserCheck, AlertTriangle, ScrollText, BookOpen, Library, Landmark, Database, FileText, BadgeCheck, Sparkles, LogIn, Mail, Lock, KeyRound, Eye, EyeOff, ArrowRight, HelpCircle, Building2, UserRound, Search, Stethoscope, ClipboardCheck, Check } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import { Alert, Button, Field, Art } from '../components/ui.jsx';
import '../auth.css';

const POINTS = [
  [Quote, 'Every statement traced', 'Click any sentence to see the exact passage or calculation behind it.'],
  [Scale, 'Disagreement shown', 'Supporting and contradicting evidence, side by side.'],
  [History, 'Re-run and audited', 'See exactly what changed since the last run.'],
  [UserCheck, 'People decide', 'Findings are reviewed and signed off by your experts.'],
];
const SOURCES = [[AlertTriangle, 'FDA reports'], [ScrollText, 'US labels'], [BookOpen, 'PubMed'], [Library, 'Europe PMC'], [Landmark, 'CDSCO / PvPI'], [Database, 'Your data']];

function Brand({ light }) {
  return (
    <Link to="/welcome" className={`au-brand${light ? ' is-light' : ''}`} aria-label="PharmacoRAG home">
      <Logo height={44} />
    </Link>
  );
}

/* A drawn preview of a brief: statements with bold figures and source tags, the source
   passage it points to, and the checking badge. Illustrative example content. */
function Preview() {
  return (
    <div className="au-visual" aria-hidden="true">
      <div className="au-brief">
        <div className="au-brief-top">
          <span className="au-chip"><FileText size={13} />Brief · example</span>
          <span className="au-strength"><i /><i /><i /><i className="off" />Strong evidence</span>
        </div>
        <h3>Carbamazepine and severe skin reactions</h3>
        <p>Associated with SJS/TEN across <b>4,442</b> reports, with a reporting odds ratio of <b>2.95</b>. <span className="au-cite m">M1</span><span className="au-cite m">M4</span></p>
        <p>Carriers of HLA-B*15:02 show up to a <b>172-fold</b> higher risk. <span className="au-cite">E1</span><span className="au-cite on">E21</span></p>
      </div>
      <div className="au-source">
        <span className="au-source-head"><BookOpen size={13} />E21 · Published study</span>
        <p>“…carriers had a <mark>172-fold higher risk</mark> of SJS/TEN than non-carriers…”</p>
      </div>
      <div className="au-check"><BadgeCheck size={15} />Every figure checked</div>
    </div>
  );
}

function Side() {
  return (
    <aside className="au-side">
      <Brand />
      <div className="au-side-body">
        <span className="au-kicker"><Sparkles size={14} />Drug safety workspace</span>
        <h2>Drug safety answers you can <span className="au-hl">defend.</span></h2>
        <Preview />
        <ul className="au-points">
          {POINTS.map(([Icon, t, d]) => (
            <li key={t}><span className="au-point-icon"><Icon size={17} /></span><div><b>{t}</b><span>{d}</span></div></li>
          ))}
        </ul>
      </div>
      <div className="au-sources">
        <span>Evidence from</span>
        <ul>{SOURCES.map(([Icon, t]) => <li key={t}><Icon size={13} />{t}</li>)}</ul>
      </div>
    </aside>
  );
}

function Shell({ children, wide, beside }) {
  return (
    <div className="au-wrap">
      <Side />
      <main className="au-main">
        <ThemeToggle className="au-theme" />
        <div className="au-mobile-brand"><Brand /></div>
        <div className={`au-center${beside ? ' has-beside' : ''}`}>
          {beside}
          <div className={`au-card${wide ? ' is-wide' : ''}`}>{children}</div>
        </div>
        <p className="au-secure"><ShieldCheck size={14} />Two-step sign-in supported · Every change is logged</p>
      </main>
    </div>
  );
}

function AuthInput({ icon: Icon, label, hint, type = 'text', ...p }) {
  const [show, setShow] = useState(false);
  const isPw = type === 'password';
  return (
    <div className="field au-field">
      <label>{label}</label>
      <div className="au-input">
        {Icon && <Icon size={17} className="au-input-icon" aria-hidden="true" />}
        <input className="input" type={isPw && show ? 'text' : type} {...p} />
        {isPw && <button type="button" className="au-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>}
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

const ROLE_ICONS = {
  'Organisation admin': Building2, 'Safety lead': ShieldCheck, Investigator: Search,
  'Medical reviewer': Stethoscope, Auditor: ClipboardCheck, Viewer: Eye,
};

/** One button per demo role; a click fills in that account's email and password. */
function DemoAccounts({ demo, picked, onPick }) {
  return (
    <section className="au-demo" aria-labelledby="au-demo-title">
      <span id="au-demo-title" className="au-demo-title">Try a demo account</span>
      <div className="au-demo-list">
        {demo.accounts.map((a) => {
          const Icon = ROLE_ICONS[a.role] || UserRound;
          const on = picked === a.email;
          return (
            <button key={a.email} type="button" className={`au-demo-btn${on ? ' is-on' : ''}`} aria-pressed={on}
              onClick={() => onPick(a)} title={`Fill in ${a.email}`}>
              {on ? <Check size={14} /> : <Icon size={14} />}<span>{a.role}</span>
            </button>
          );
        })}
      </div>
      <span className="au-demo-note">Fills in the email and password</span>
    </section>
  );
}

function CardHead({ icon: Icon, title, sub }) {
  return (
    <div className="au-head">
      <span className="au-head-icon"><Icon size={20} /></span>
      <h1>{title}</h1>
      {sub && <p>{sub}</p>}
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
  const [picked, setPicked] = useState('');
  const submitRef = useRef(null);
  useEffect(() => { api.get('/auth/config').then(setCfg).catch(() => {}); }, []);
  const pickDemo = (a) => {
    setF({ email: a.email, password: cfg.demo.password, code: '' });
    setNeedCode(false); setErr(''); setPicked(a.email);
    submitRef.current?.focus();
  };
  useEffect(() => { if (user) nav(sp.get('next') || '/', { replace: true }); }, [user]); // eslint-disable-line
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await login({ email: f.email, password: f.password, code: needCode ? f.code : undefined }); }
    catch (ex) { if (ex.code === 'mfa_required') setNeedCode(true); else setErr(ex.message); }
    finally { setBusy(false); }
  };
  return (
    <Shell beside={cfg.demo?.accounts?.length ? <DemoAccounts demo={cfg.demo} picked={picked} onPick={pickDemo} /> : null}>
      <form className="au-form" onSubmit={submit}>
        <CardHead icon={LogIn} title="Welcome back" sub="Sign in to your drug safety workspace." />
        {err && <Alert tone="danger">{err}</Alert>}
        <AuthInput icon={Mail} label="Work email" type="email" autoComplete="email" required placeholder="you@organisation.com" value={f.email} onChange={(e) => { setF({ ...f, email: e.target.value }); setPicked(''); }} />
        <AuthInput icon={Lock} label="Password" type="password" autoComplete="current-password" required placeholder="Your password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        {needCode && <AuthInput icon={KeyRound} label="6-digit code from your authenticator app" inputMode="numeric" autoComplete="one-time-code" autoFocus value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />}
        <button type="submit" ref={submitRef} className="btn btn-primary au-submit" disabled={busy}>{busy ? <span className="spinner" /> : <>{needCode ? 'Verify and sign in' : 'Sign in'}<ArrowRight size={18} /></>}</button>
        <p className="au-help"><HelpCircle size={15} />Forgot your password? Ask your organisation administrator for a reset link.</p>
        {cfg.allowSignup && <>
          <div className="au-or"><span>New to PharmacoRAG?</span></div>
          <Link to="/signup" className="btn au-secondary"><Building2 size={17} />Create an organisation workspace</Link>
        </>}
      </form>
    </Shell>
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
    <Shell wide>
      <form className="au-form" onSubmit={submit}>
        <CardHead icon={Building2} title="Create your workspace" sub="You will be the administrator and can invite your team next." />
        {err && <Alert tone="danger">{err}</Alert>}
        <AuthInput icon={Building2} label="Organisation name" required value={f.organisation} onChange={set('organisation')} placeholder="e.g. Sunrise Generics — Drug Safety" />
        <div className="grid grid-2 au-grid">
          <Field label="Type of organisation"><select className="select" value={f.industry} onChange={set('industry')}><option value="">Choose…</option><option>Pharmaceutical company</option><option>Contract research / safety services</option><option>Hospital or medical college</option><option>Research institution</option><option>Regulator</option><option>Other</option></select></Field>
          <Field label="Size"><select className="select" value={f.size} onChange={set('size')}><option value="">Choose…</option><option>1–10</option><option>11–50</option><option>51–250</option><option>250+</option></select></Field>
        </div>
        <AuthInput icon={UserRound} label="Your name" required autoComplete="name" value={f.name} onChange={set('name')} />
        <AuthInput icon={Mail} label="Work email" type="email" required autoComplete="email" value={f.email} onChange={set('email')} />
        <AuthInput icon={Lock} label="Password" type="password" hint="At least 10 characters, with letters and numbers." required autoComplete="new-password" value={f.password} onChange={set('password')} />
        <button type="submit" className="btn btn-primary au-submit" disabled={busy}>{busy ? <span className="spinner" /> : <>Create workspace<ArrowRight size={18} /></>}</button>
        <p className="au-switch">Already have an account? <Link to="/login">Sign in</Link></p>
      </form>
    </Shell>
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
    <Shell>
      <form className="au-form" onSubmit={submit}>
        {!info && !err && <p className="muted">Checking your link…</p>}
        {err && <Alert tone="danger">{err}</Alert>}
        {info && <>
          <CardHead icon={reset ? KeyRound : UserCheck} title={reset ? 'Choose a new password' : `Join ${info.organisation}`} sub={reset ? `For ${info.email}` : `You have been invited as ${info.role} (${info.email}).`} />
          {!reset && !info.hasAccount && <AuthInput icon={UserRound} label="Your name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}
          <AuthInput icon={Lock} type="password" required label={reset ? 'New password' : info.hasAccount ? 'Your existing password' : 'Choose a password'} hint={info.hasAccount && !reset ? 'You already have an account; sign in to accept.' : 'At least 10 characters, with letters and numbers.'} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <button type="submit" className="btn btn-primary au-submit" disabled={busy}>{busy ? <span className="spinner" /> : <>{reset ? 'Save password' : 'Accept invitation'}<ArrowRight size={18} /></>}</button>
        </>}
      </form>
    </Shell>
  );
}

export function NoOrganisation() {
  const { logout } = useAuth();
  return (
    <div className="auth-form" style={{ minHeight: '100vh' }}>
      <ThemeToggle className="au-theme" />
      <div className="card card-pad stack" style={{ maxWidth: 460 }}>
        <h1>No active workspace</h1>
        <p className="muted">Your account is not currently a member of an active organisation. Ask your administrator for an invitation, or create a new workspace.</p>
        <div className="row"><Link className="btn btn-primary" to="/signup">Create a workspace</Link><Button onClick={logout}>Sign out</Button></div>
      </div>
    </div>
  );
}

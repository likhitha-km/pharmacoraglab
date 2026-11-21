import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PlusCircle, AlertTriangle, ClipboardCheck, FolderSearch, Eye, CalendarClock, CheckCircle2, ArrowRight, Sparkles, Search, Shield, Quote, Scale, History, UserCheck } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { useLoad, Card, Empty, Loading, ErrorState, StatusBadge, AttentionBadge, PriorityBadge, timeAgo, fmtDate, Badge } from '../components/ui.jsx';

const SUGGESTIONS = [
  ['Carbamazepine skin reactions in India', 'Is there evidence of severe skin reactions with carbamazepine in Indian patients, and what supports or contradicts it?'],
  ['Nimesulide liver injury in children', 'Is nimesulide associated with liver injury in children?'],
  ['Metformin lactic acidosis', 'Is lactic acidosis reported more often with metformin compared with sitagliptin?'],
  ['Levofloxacin tendon rupture', 'Is levofloxacin associated with tendon rupture in older adults?'],
  ['Amoxicillin allergic reactions', 'What is the evidence on serious allergic reactions with amoxicillin?'],
  ['Atorvastatin muscle injury', 'Is atorvastatin associated with muscle injury such as rhabdomyolysis?'],
];

const STEPS = [
  [Search, 'Ask in plain language', 'Describe the concern in your own words. Brand names, misspellings and Indian names are understood.'],
  [Quote, 'Every statement traced', 'Cases, studies, labels and regulatory actions are gathered; each sentence links to its exact source.'],
  [Scale, 'Disagreement shown', 'Supporting and contradicting evidence side by side, with honest figures and data-quality notes.'],
  [UserCheck, 'Your experts decide', 'Reviewers check, annotate and sign off. Every action is recorded and every run can be repeated.'],
];

const EXAMPLES = [
  'Is there evidence of severe skin reactions with carbamazepine in Indian patients, and what supports or contradicts it?',
  'Is nimesulide associated with liver injury in children?',
  'Is lactic acidosis reported more often with metformin compared with sitagliptin?',
  'What are the main reported safety concerns for levofloxacin in older adults?',
];

export default function Dashboard() {
  const { user, org, can } = useAuth();
  const nav = useNavigate();
  const { data, error, loading, reload } = useLoad('/dashboard');
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const [ask, setAsk] = useState('');
  if (error) return <div className="content"><ErrorState error={error} onRetry={reload} /></div>;
  const c = data?.counts || {};
  const fresh = data && !data.recent.length;
  const first = (user?.name || '').replace(/^(dr|prof|mr|mrs|ms|miss|shri|smt)\.?\s+/i, '').split(' ')[0];
  const start = (q) => nav(`/investigations/new?q=${encodeURIComponent(q)}`);
  return (
    <>
      <section className="molecular-bg">
        <div className="hero">
          <span className="hero-pill"><Shield size={14} />{greeting}, {first} · {org?.name}</span>
          <h1>Ask anything about <em>drug safety.</em><br />Get evidence you can defend.</h1>
          <p>Reported cases, published studies, product labels and India’s regulatory actions — weighed for and against, with every statement traced to its source.</p>
          {can('investigation.create') ? (
            <>
              <form className="ask-bar" onSubmit={(e) => { e.preventDefault(); if (ask.trim().length >= 8) start(ask.trim()); }}>
                <Search size={18} />
                <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="e.g. Is there evidence of liver injury with nimesulide in children?" aria-label="Ask a drug-safety question" />
                <button type="submit" disabled={ask.trim().length < 8} aria-label="Start investigation"><ArrowRight size={18} /></button>
              </form>
              <div className="suggestions">{SUGGESTIONS.map(([label, q]) => <button key={label} className="chip" onClick={() => start(q)}>{label}</button>)}</div>
            </>
          ) : <p className="small muted" style={{ marginTop: 18 }}>Your role can read and review investigations shared with you.</p>}
        </div>
      </section>
      <section className="stats-band" aria-label="Your workload">
        <div className="inner">
          <Link to="/investigations?status=draft,in_progress,changes_requested"><div className="num">{data ? c.active : '–'}</div><div className="lbl">Active investigations</div></Link>
          <Link to="/review"><div className="num">{data ? c.pending_review : '–'}</div><div className="lbl">Waiting for review</div></Link>
          <Link to="/investigations?attention=high"><div className="num">{data ? c.attention : '–'}</div><div className="lbl">Need attention</div></Link>
          <Link to="/investigations?status=reviewed"><div className="num">{data ? c.reviewed : '–'}</div><div className="lbl">Reviewed and signed off</div></Link>
        </div>
      </section>
      <div className="content">
      {loading && !data ? <Loading lines={6} /> : <>
        {fresh ? (
          <div className="stack" style={{ gap: 18 }}>
            <div style={{ textAlign: 'center', margin: '18px 0 6px' }}><h2 className="section-title" style={{ fontSize: 26 }}>How PharmacoRAG works</h2><p className="muted">From a plain question to a reviewed, defensible brief.</p></div>
            <div className="grid grid-4">{STEPS.map(([Icon, t, d], i) => (
              <div key={t} className="card feature"><span className="step">{i + 1}</span><span className="icon"><Icon size={22} /></span><h3>{t}</h3><p className="small muted">{d}</p></div>
            ))}</div>
            <div className="grid grid-3" style={{ marginTop: 6 }}>
              <div className="card card-pad card-accent"><b>What it is</b><p className="small muted">An investigation workspace for safety professionals, built on public evidence and your own data.</p></div>
              <div className="card card-pad card-accent warn"><b>What it is not</b><p className="small muted">Not a case-processing system, and it does not make clinical or regulatory decisions.</p></div>
              <div className="card card-pad card-accent ok"><b>How to trust it</b><p className="small muted">Every figure shows how it was calculated; every statement shows its source; every change is logged.</p></div>
            </div>
          </div>
        ) : (
          <div className="split">
            <div className="stack" style={{ gap: 16 }}>
              {data.attention.length > 0 && (
                <Card title="Needs attention" actions={<Link to="/investigations?attention=high" className="small">See all</Link>} pad={false}>
                  {data.attention.map((i) => (
                    <Link key={i.id} to={`/investigations/${i.id}`} style={{ display: 'block', padding: '12px 18px', borderBottom: '1px solid var(--border)', color: 'inherit' }}>
                      <div className="spread"><b>{i.ref} · {i.title}</b><StatusBadge status={i.status} /></div>
                      <div className="small muted" style={{ marginTop: 3 }}>{(i.attention?.reasons || []).slice(0, 2).join(' ')}</div>
                    </Link>
                  ))}
                </Card>
              )}
              <Card title="Recent investigations" actions={<Link to="/investigations" className="small">All investigations</Link>} pad={false}>
                <div className="table-wrap"><table className="table">
                  <thead><tr><th>Investigation</th><th>Status</th><th>Assessment</th><th>Owner</th><th>Updated</th></tr></thead>
                  <tbody>{data.recent.map((i) => (
                    <tr key={i.id} className="clickable" onClick={() => nav(`/investigations/${i.id}`)}>
                      <td><div style={{ fontWeight: 550 }}>{i.title}</div><div className="tiny muted row">{i.ref}<AttentionBadge attention={i.attention} /><PriorityBadge priority={i.priority} /></div></td>
                      <td><StatusBadge status={i.status} />{i.run_state === 'running' && <div className="tiny muted" style={{ marginTop: 3 }}>Running…</div>}</td>
                      <td className="small">{i.assessment || <span className="muted">Not run yet</span>}</td>
                      <td className="small">{i.owner_name}</td>
                      <td className="small muted nowrap">{timeAgo(i.updated_at)}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </Card>
            </div>
            <div className="stack" style={{ gap: 16 }}>
              <Card title="Your reviews">
                {data.myReviews.length === 0 ? <p className="small muted">Nothing waiting for your review.</p> : (
                  <div className="stack-sm">{data.myReviews.map((r) => (
                    <Link key={r.id} to={`/investigations/${r.id}?tab=review`} className="spread small" style={{ color: 'inherit' }}>
                      <span className="truncate"><b>{r.ref}</b> {r.title}</span>{r.due_date && <Badge tone={new Date(r.due_date) < new Date() ? 'danger' : 'outline'}><CalendarClock size={12} />{fmtDate(r.due_date)}</Badge>}
                    </Link>
                  ))}</div>
                )}
              </Card>
              <Card title="Medicines under investigation">
                {data.drugs.length === 0 ? <p className="small muted">None yet.</p> : (
                  <div className="row-wrap">{data.drugs.map((d) => <Link key={d.drug} to={`/medicines/${encodeURIComponent(d.drug)}`} className="chip">{d.drug}<span className="muted">{d.n}</span></Link>)}</div>
                )}
              </Card>
              <Card title="Recent activity">
                {data.activity.length === 0 ? <p className="small muted">No activity yet.</p> : (
                  <div className="timeline">{data.activity.map((a, i) => (
                    <div key={i} className="timeline-item"><div><div className="small">{a.summary}</div><div className="tiny muted">{a.actor || 'Automatic'} · {timeAgo(a.created_at)}</div></div></div>
                  ))}</div>
                )}
              </Card>
              {c.watching > 0 && <Link to="/watchlist" className="card card-pad row" style={{ color: 'inherit' }}><Eye size={16} />{c.watching} question{c.watching === 1 ? ' is' : 's are'} re-checked automatically</Link>}
            </div>
          </div>
        )}
      </>}
      </div>
    </>
  );
}

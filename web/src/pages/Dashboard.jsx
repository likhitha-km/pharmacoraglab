import React, { useContext, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PlusCircle, AlertTriangle, ClipboardCheck, FolderSearch, Eye, CalendarClock, CheckCircle2, ArrowRight, Sparkles, Search, Shield, Quote, Scale, History, UserCheck, Activity, Clock, FolderClock, Pill, TrendingUp } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { useLoad, Card, Empty, Art, Loading, ErrorState, StatusBadge, AttentionBadge, PriorityBadge, timeAgo, fmtDate, Badge } from '../components/ui.jsx';
import { SceneContext } from '../components/Layout.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';
import ChapterHead from '../components/motion/ChapterHead.jsx';
import ChapterIndex from '../components/motion/ChapterIndex.jsx';
import AgentTeam from '../components/AgentTeam.jsx';
import { useActiveChapter, useCountUp, useInView } from '../hooks/motion.js';

const CHAPTERS = [
  { id: 'ch-ask', num: '01', title: 'Ask', scene: 'molecules' },
  { id: 'ch-workload', num: '02', title: 'Your workload', scene: 'research' },
  { id: 'ch-method', num: '03', title: 'Method', scene: 'library' },
  { id: 'ch-team', num: '04', title: 'The team', scene: 'research' },
  { id: 'ch-principles', num: '05', title: 'Principles', scene: 'shield' },
];

function CountLink({ to, value, label, start }) {
  const n = useCountUp(value ?? 0, start);
  return <Link to={to}><div className="num">{value == null ? '–' : n}</div><div className="lbl">{label}</div></Link>;
}

const SUGGESTIONS = [
  ['Carbamazepine skin reactions in India', 'Is there evidence of severe skin reactions with carbamazepine in Indian patients, and what supports or contradicts it?'],
  ['Nimesulide liver injury in children', 'Is nimesulide associated with liver injury in children?'],
  ['Metformin lactic acidosis', 'Is lactic acidosis reported more often with metformin compared with sitagliptin?'],
  ['Levofloxacin tendon rupture', 'Is levofloxacin associated with tendon rupture in older adults?'],
  ['Amoxicillin allergic reactions', 'What is the evidence on serious allergic reactions with amoxicillin?'],
  ['Atorvastatin muscle injury', 'Is atorvastatin associated with muscle injury such as rhabdomyolysis?'],
];

const STEPS = [
  [Search, 'Ask in plain language', 'Describe the concern in your own words. Brand names, misspellings and Indian names are understood.', 'step-1', 'The reaction in a question, matched to the reaction terms used in reports, with how many reports each has.'],
  [Quote, 'Every statement traced', 'Cases, studies, labels and regulatory actions are gathered; each sentence links to its exact source.', 'step-2', 'A statement in a brief, ending with a tag that links to its source.'],
  [Scale, 'Disagreement shown', 'Supporting and contradicting evidence side by side, with honest figures and data-quality notes.', 'step-3', 'The contradicting and inconclusive evidence columns, with a note that finding no contradicting evidence does not prove there is none.'],
  [UserCheck, 'Your experts decide', 'Reviewers check, annotate and sign off. Every action is recorded and every run can be repeated.', 'step-4', 'Review history: a brief submitted for review and approved by a medical reviewer, with their notes.'],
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
  const active = useActiveChapter(CHAPTERS.map((ch) => ch.id));
  const setScene = useContext(SceneContext);
  useEffect(() => { setScene(CHAPTERS.find((ch) => ch.id === active)?.scene || null); }, [active, setScene]);
  useEffect(() => () => setScene(null), [setScene]);
  const bandRef = useRef(null);
  const bandIn = useInView(bandRef, { rootMargin: '0px 0px -20% 0px' });
  if (error) return <div className="content"><ErrorState error={error} onRetry={reload} /></div>;
  const c = data?.counts || {};
  const fresh = data && !data.recent.length;
  const first = (user?.name || '').replace(/^(dr|prof|mr|mrs|ms|miss|shri|smt)\.?\s+/i, '').split(' ')[0];
  const start = (q) => nav(`/investigations/new?q=${encodeURIComponent(q)}`);
  return (
    <>
      <ChapterIndex variant="rail" chapters={CHAPTERS} active={active} />
      <section className="molecular-bg chapter" id="ch-ask" aria-label="01 Ask">
        <div className="hero">
          <span className="hero-pill" data-reveal="fade"><Shield size={14} />{greeting}, {first} · {org?.name}</span>
          <RevealHeading as="h1" delay={120} underlineEm parts={[{ text: 'Ask anything about ' }, { text: 'drug safety.', em: true }, { br: true }, { text: 'Get evidence you can defend.' }]} />
          <p data-reveal style={{ '--d': '420ms' }}>Reported cases, published studies, product labels and India’s regulatory actions — weighed for and against, with every statement traced to its source.</p>
          {can('investigation.create') ? (
            <>
              <form className="ask-bar" data-reveal style={{ '--d': '560ms' }} onSubmit={(e) => { e.preventDefault(); if (ask.trim().length >= 8) start(ask.trim()); }}>
                <Search size={18} />
                <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="e.g. Is there evidence of liver injury with nimesulide in children?" aria-label="Ask a drug-safety question" />
                <button type="submit" disabled={ask.trim().length < 8} aria-label="Start investigation"><ArrowRight size={18} /></button>
              </form>
              <div className="suggestions" data-reveal-stagger style={{ '--stagger-offset': '680ms' }}>{SUGGESTIONS.map(([label, q]) => <button key={label} className="chip" onClick={() => start(q)}>{label}</button>)}</div>
            </>
          ) : <p className="small muted" style={{ marginTop: 18 }}>Your role can read and review investigations shared with you.</p>}
        </div>
      </section>

      <section className="chapter" id="ch-workload" aria-label="02 Your workload">
        <div className="content chapter-band" style={{ paddingBottom: 0 }}>
          <ChapterHead num="02" kicker="Your workload" title="Where your investigations stand today" lede="Open work, reviews waiting for a decision, and anything the evidence suggests needs attention first." />
        </div>
        <div className="stats-band" ref={bandRef} data-reveal="fade">
          <div className="inner">
            <CountLink to="/investigations?status=draft,in_progress,changes_requested" value={data?.counts.active} label="Active investigations" start={bandIn && !!data} />
            <CountLink to="/review" value={data?.counts.pending_review} label="Waiting for review" start={bandIn && !!data} />
            <CountLink to="/investigations?attention=high" value={data?.counts.attention} label="Need attention" start={bandIn && !!data} />
            <CountLink to="/investigations?status=reviewed" value={data?.counts.reviewed} label="Reviewed and signed off" start={bandIn && !!data} />
          </div>
        </div>
      <div className="content" style={{ paddingTop: 28 }}>
      {loading && !data ? <Loading lines={6} /> : <>
        {fresh ? (
          <Card className="card-accent" >
            <div className="row" style={{ gap: 14, alignItems: 'flex-start' }} data-reveal>
              <Sparkles size={20} style={{ color: 'var(--accent)', flex: 'none', marginTop: 2 }} />
              <div><b>No investigations yet.</b><p className="small muted">Ask your first question above, or pick one of the suggestions. Your open work, reviews and alerts will appear here.</p></div>
            </div>
          </Card>
        ) : (
          <div className="split">
            <div className="stack stack-lg">
              {data.attention.length > 0 && (
                <div data-reveal><Card icon={AlertTriangle} title="Needs attention" actions={<Link to="/investigations?attention=high" className="small">See all</Link>} pad={false}>
                  {data.attention.map((i) => (
                    <Link key={i.id} to={`/investigations/${i.id}`} className="attn-item" style={{ color: 'inherit' }}>
                      <div className="spread"><b>{i.ref} · {i.title}</b><StatusBadge status={i.status} /></div>
                      <div className="small muted">{(i.attention?.reasons || []).slice(0, 2).join(' ').replace(/(?<=\S )(With|And|Of|Or|The|In|To|For)\b(?= \S)/g, (w) => w.toLowerCase())}</div>
                    </Link>
                  ))}
                </Card></div>
              )}
              <div data-reveal style={{ '--d': '80ms' }}><Card icon={FolderClock} title="Recent investigations" actions={<Link to="/investigations" className="small">All investigations</Link>} pad={false}>
                <div className="table-wrap"><table className="table">
                  <thead><tr><th>Investigation</th><th>Status</th><th>Assessment</th><th>Owner</th><th>Updated</th></tr></thead>
                  <tbody data-reveal-stagger>{data.recent.map((i) => (
                    <tr key={i.id} className="clickable" onClick={() => nav(`/investigations/${i.id}`)}>
                      <td><div style={{ fontWeight: 550 }}>{i.title}</div><div className="tiny muted row">{i.ref}<AttentionBadge attention={i.attention} /><PriorityBadge priority={i.priority} /></div></td>
                      <td><StatusBadge status={i.status} />{i.run_state === 'running' && <div className="tiny muted" style={{ marginTop: 3 }}>Running…</div>}</td>
                      <td className="small">{i.assessment || <span className="muted">Not run yet</span>}</td>
                      <td className="small nowrap">{i.owner_name}</td>
                      <td className="small muted nowrap">{timeAgo(i.updated_at)}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </Card></div>
            </div>
            <div className="stack stack-lg" data-reveal-stagger>
              <Card icon={ClipboardCheck} title="Your reviews">
                {data.myReviews.length === 0 ? <p className="small muted">Nothing waiting for your review.</p> : (
                  <div className="stack-sm">{data.myReviews.map((r) => (
                    <Link key={r.id} to={`/investigations/${r.id}?tab=review`} className="spread small" style={{ color: 'inherit' }}>
                      <span className="truncate"><b>{r.ref}</b> {r.title}</span>{r.due_date && <Badge tone={new Date(r.due_date) < new Date() ? 'danger' : 'outline'}><CalendarClock size={12} />{fmtDate(r.due_date)}</Badge>}
                    </Link>
                  ))}</div>
                )}
              </Card>
              <Card icon={Pill} title="Medicines under investigation">
                {data.drugs.length === 0 ? <p className="small muted">None yet.</p> : (
                  <div className="row-wrap">{data.drugs.map((d) => <Link key={d.drug} to={`/medicines/${encodeURIComponent(d.drug)}`} className="chip">{d.drug}<span className="muted">{d.n}</span></Link>)}</div>
                )}
              </Card>
              <Card icon={Activity} title="Reactions under investigation">
                {!data.reactions?.length ? <p className="small muted">None yet.</p> : (
                  <div className="row-wrap">{data.reactions.map((r) => <Link key={r.reaction} to={`/investigations?q=${encodeURIComponent(r.reaction)}`} className="chip" title={r.reaction.length > 34 ? r.reaction : undefined}>{(() => { const t = (r.reaction.charAt(0).toUpperCase() + r.reaction.slice(1)).replace(/stevens-johnson/i, 'Stevens-Johnson'); return t.length > 34 ? `${t.slice(0, t.lastIndexOf(' ', 32))}…` : t; })()}<span className="muted">{r.n}</span></Link>)}</div>
                )}
              </Card>
              {data.trend?.length > 0 && (() => {
                const max = Math.max(1, ...data.trend.map((w) => w.opened));
                const total = data.trend.reduce((n, w) => n + w.opened, 0);
                const flagged = data.trend.reduce((n, w) => n + w.flagged, 0);
                return (
                  <Card icon={TrendingUp} title="New investigations, last 8 weeks">
                    <div className="trend-bars" role="img" aria-label={`${total} investigations opened in the last 8 weeks, ${flagged} flagged as needing attention`}>
                      {data.trend.map((w) => (
                        <div key={w.week} className="trend-col" title={`Week of ${new Date(w.week).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${w.opened} opened, ${w.flagged} needing attention`}>
                          <div className="trend-bar" style={{ height: `${(w.opened / max) * 100}%` }}>{w.flagged > 0 && <span className="trend-flag" style={{ height: `${(w.flagged / Math.max(1, w.opened)) * 100}%` }} />}</div>
                          <span className="trend-label">{new Date(w.week).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                        </div>
                      ))}
                    </div>
                    <p className="tiny muted" style={{ marginTop: 8 }}>{total} opened · {flagged} needing attention (darker part of each bar)</p>
                  </Card>
                );
              })()}
              <Card icon={Clock} title="Recent activity">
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
      </section>

      <section className="chapter" id="ch-method" aria-label="03 Method">
        <div className="content chapter-band">
          <ChapterHead num="03" kicker="Method" title="From a plain question to a defensible brief" lede="Four steps, each visible and reviewable — nothing happens out of sight." />
          <div className="pillars" data-reveal-stagger>
            {STEPS.map(([Icon, t, d, shot, alt], i) => (
              <div key={t} className="pillar">
                <Art name={shot} className="pillar-art" />
                <span className="pillar-n">{String(i + 1).padStart(2, '0')}</span>
                <span className="icon"><Icon size={20} /></span>
                <h3>{t}</h3>
                <p className="small muted">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="chapter" id="ch-team" aria-label="04 The team">
        <div className="content chapter-band">
          <ChapterHead num="04" kicker="The team" title="Nine specialist agents behind every brief" lede="Each investigation is carried out by a team of agents with one job each, run in order by a coordinator and checked at every step." />
          <AgentTeam />
        </div>
      </section>

      <section className="chapter" id="ch-principles" aria-label="05 Principles">
        <div className="content chapter-band" style={{ paddingBottom: 64 }}>
          <ChapterHead num="05" kicker="Principles" title="What it is, what it is not, and how to trust it" />
          <div className="grid grid-3" data-reveal-stagger>
            <div className="card card-pad card-accent"><b>What it is</b><p className="small muted">An investigation workspace for safety professionals, built on public evidence and your own data.</p></div>
            <div className="card card-pad card-accent warn"><b>What it is not</b><p className="small muted">Not a case-processing system, and it does not make clinical or regulatory decisions.</p></div>
            <div className="card card-pad card-accent ok"><b>How to trust it</b><p className="small muted">Every figure shows how it was calculated; every statement shows its source; every change is logged.</p></div>
          </div>
        </div>
      </section>
    </>
  );
}

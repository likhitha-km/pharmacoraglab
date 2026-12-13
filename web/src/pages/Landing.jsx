import React, { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Shield, ArrowRight, CheckCircle2, Calculator, ListChecks, Scale, BookOpenText, BellRing, UserCheck, Search, Quote, LogIn, AlertTriangle, ScrollText, BookOpen, Library, Landmark, Database, Bot, Layers, BadgeCheck, Plug, Network, KeyRound, Box } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { Art } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';
import CursorTrail from '../components/CursorTrail.jsx';
import Logo from '../components/Logo.jsx';
import AgentTeam from '../components/AgentTeam.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import '../landing.css';

const SOURCES = [
  ['FDA adverse event reports', AlertTriangle],
  ['US product labels', ScrollText],
  ['PubMed', BookOpen],
  ['Europe PMC', Library],
  ['CDSCO / PvPI actions', Landmark],
  ['Your own case data', Database],
];

const STEPS = [
  [Search, 'Ask in plain language', 'Describe the concern in your own words. Brand names, misspellings and Indian names are understood.', 'step-1', 'The reaction in a question, matched to the reaction terms used in reports, with how many reports each has.'],
  [Quote, 'Every statement traced', 'Cases, studies, labels and regulatory actions are gathered; each sentence links to its exact source.', 'step-2', 'Statements in a brief, each ending with a tag that links to its source.'],
  [Scale, 'Disagreement shown', 'Supporting and contradicting evidence side by side, with honest figures and data-quality notes.', 'step-3', 'The contradicting and inconclusive evidence columns, with a note that finding none does not prove there is none.'],
  [UserCheck, 'Your experts decide', 'Reviewers check, annotate and sign off. Every action is recorded and every run can be repeated.', 'step-4', 'Review history: a brief submitted for review and approved by a medical reviewer.'],
];

const FEATURES = [
  [Calculator, 'Figures are calculated, never written', 'Counts, rates and comparisons come from fixed calculations, and each one shows how it was worked out.'],
  [ListChecks, 'Every sentence is checked', 'Each statement is compared with its sources before you see it. Unsupported ones are removed; figures missing from a source are flagged.'],
  [Scale, 'Evidence against is looked for', 'A dedicated search looks for studies that challenge the link, so the brief shows disagreement instead of hiding it.'],
  [BookOpenText, 'Full articles, not just abstracts', 'For free-to-read studies, the most relevant paragraph is taken from the full article.'],
  [BellRing, 'Re-checked on a schedule', 'Watch a question and you are told when new reports, studies or regulatory actions change the picture.'],
  [UserCheck, 'People sign off', 'Reviewers comment, request changes and approve. Every action is kept in a log that shows if anything was altered.'],
  [Box, 'Re-calculated independently', 'A second implementation re-computes every reporting ratio in an isolated sandbox; any difference is shown to the reviewer.'],
];

const AGENT_WAYS = [
  [Plug, 'An MCP server for any agent', 'Claude, IDE assistants and agent frameworks can screen a medicine–reaction pair, search for counter-evidence, read labels and India regulatory actions — with the same tested figures and caveats.'],
  [Network, 'Discoverable over A2A', 'A public Agent Card describes PharmacoRAG’s skills, so agent directories such as Wellknown can list it and other agents can call it.'],
  [KeyRound, 'Agents propose, people decide', 'With a scoped agent token an outside agent can read briefs and open a draft investigation. Only a person can confirm the plan, run it and sign it off.'],
];

const MCP_SNIPPET = `claude mcp add --transport http pharmacorag \\
  https://YOUR-HOST/mcp

# tools: screen_signal · map_reaction_terms · search_literature
#        label_warnings · india_regulatory_actions
#        compute_disproportionality · resolve_medicine
# with an agent token: list_investigations · get_brief
#                      propose_investigation`;

/** A wordmark sized from its measured width so it fills the footer exactly, on any screen and once fonts load. */
function FitWordmark({ text }) {
  const box = useRef(null);
  const word = useRef(null);
  useLayoutEffect(() => {
    let perPx = 0;   // text width per 1px of font size, measured once fonts are ready
    let lastW = -1;
    const measure = () => {
      const el = word.current;
      el.style.fontSize = '100px';
      perPx = el.getBoundingClientRect().width / 100;
      lastW = -1;
    };
    const fit = () => {
      const width = box.current?.clientWidth || 0;
      if (!perPx || width === lastW) return; // only a real width change re-fits; height changes are ours
      lastW = width;
      word.current.style.fontSize = `${Math.floor((width / perPx) * 0.99 * 100) / 100}px`;
    };
    measure(); fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box.current);
    document.fonts?.ready.then(() => { measure(); fit(); });
    return () => ro.disconnect();
  }, []);
  return <div ref={box} className="landing-wordmark-box" aria-hidden="true"><span ref={word} className="landing-wordmark">{text}</span></div>;
}

/** Public front page: what PharmacoRAG is, how it works, and why its briefs can be trusted. */
export default function Landing() {
  const { user } = useAuth();
  const primary = user ? { to: '/', label: 'Open your workspace' } : { to: '/signup', label: 'Create a workspace' };
  return (
    <div className="landing">
      <CursorTrail />
      <header className="landing-nav">
        <Link to="/welcome" className="landing-brand" aria-label="PharmacoRAG home">
          <Logo height={40} />
        </Link>
        <nav className="landing-links" aria-label="On this page">
          <a href="#how">How it works</a>
          <a href="#team">The team</a>
          <a href="#agents">For agents</a>
          <a href="#why">Why trust it</a>
          <a href="#sources">Sources</a>
        </nav>
        <div className="landing-actions">
          <ThemeToggle className="landing-theme" />
          {!user && <Link to="/login" className="btn btn-dark"><LogIn size={15} />Sign in</Link>}
          <Link to={primary.to} className="btn btn-primary" aria-label={primary.label}><span className="label-long">{primary.label}</span><span className="label-short" aria-hidden="true">{user ? 'Open' : 'Get started'}</span></Link>
        </div>
      </header>

      <main>
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <span className="hero-pill" data-reveal="fade"><Shield size={14} />For drug-safety teams</span>
            <RevealHeading as="h1" delay={100} underlineEm parts={[{ text: 'Drug safety answers ' }, { text: 'you can defend.', em: true }]} />
            <p data-reveal style={{ '--d': '380ms' }}>
              Ask a safety question in plain words. PharmacoRAG gathers reported cases, published studies, product labels and
              India’s regulatory actions, weighs them for and against, and drafts a brief where every sentence links to its source.
            </p>
            <div className="landing-cta" data-reveal style={{ '--d': '500ms' }}>
              <Link to={primary.to} className="btn btn-primary btn-lg">{primary.label}<ArrowRight size={17} /></Link>
              <a href="#how" className="btn btn-lg">See how it works</a>
            </div>
            <p className="landing-note" data-reveal="fade" style={{ '--d': '620ms' }}>Built on public evidence. Your organisation’s cases and documents stay private to your workspace.</p>
          </div>
          <div className="landing-hero-art" data-reveal="fade" style={{ '--d': '200ms' }}>
            <Art name="hero" eager className="landing-art" />
            <div className="landing-satellite" aria-hidden="true">
              <span className="landing-satellite-icon"><CheckCircle2 size={18} /></span>
              <div><span className="tiny">Statement checking</span><b>13 of 13 statements confirmed against their sources</b></div>
            </div>
          </div>
        </section>

        <section className="landing-sources" id="sources" aria-label="Where the evidence comes from">
          <span className="landing-kicker">Evidence from</span>
          <ul data-reveal-stagger>{SOURCES.map(([s, Icon]) => <li key={s}><span className="src-icon" aria-hidden="true"><Icon size={18} strokeWidth={2.2} /></span>{s}</li>)}</ul>
        </section>

        <section className="landing-section" id="how">
          <div className="landing-head" data-reveal>
            <span className="landing-kicker">How it works</span>
            <h2>From a plain question to a defensible brief</h2>
            <p>Four steps, each visible and reviewable. Nothing happens out of sight.</p>
          </div>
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
        </section>

        <section className="landing-section" id="team">
          <div className="landing-head" data-reveal>
            <span className="landing-kicker">The team</span>
            <h2>Ten specialist agents behind every brief</h2>
            <p>Each investigation is carried out by a team of agents with one job each, run in order by a coordinator and checked at every step.</p>
          </div>
          <AgentTeam />
        </section>

        <section className="landing-section" id="agents">
          <div className="landing-head" data-reveal>
            <span className="landing-kicker">For agents</span>
            <h2>Plug drug-safety evidence into your own agents</h2>
            <p>PharmacoRAG is also a toolkit: an MCP server and an A2A agent that other AI agents can use, with people kept in charge of every decision.</p>
          </div>
          <div className="landing-agents">
            <div className="landing-features landing-agent-ways" data-reveal-stagger>
              {AGENT_WAYS.map(([Icon, t, d]) => (
                <article key={t} className="landing-feature">
                  <span className="icon"><Icon size={20} /></span>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </article>
              ))}
            </div>
            <pre className="landing-code" data-reveal aria-label="Connecting PharmacoRAG to Claude Code"><code>{MCP_SNIPPET}</code></pre>
          </div>
        </section>

        <section className="landing-band" aria-label="On every investigation">
          <div className="landing-band-inner" data-reveal-stagger>
            <div><span className="band-icon" aria-hidden="true"><Bot size={22} strokeWidth={2} /></span><span className="num">10</span><span>specialist agents in every investigation team, each with one job</span></div>
            <div><span className="band-icon" aria-hidden="true"><Layers size={22} strokeWidth={2} /></span><span className="num">6</span><span>kinds of evidence, from public sources and your own data</span></div>
            <div><span className="band-icon" aria-hidden="true"><BadgeCheck size={22} strokeWidth={2} /></span><span className="num">100%</span><span>of statements checked against their sources before you see them</span></div>
          </div>
        </section>

        <section className="landing-section" id="why">
          <div className="landing-head" data-reveal>
            <span className="landing-kicker">Why trust it</span>
            <h2>Built so every sentence can stand up to a reviewer</h2>
          </div>
          <div className="landing-features" data-reveal-stagger>
            {FEATURES.map(([Icon, t, d]) => (
              <article key={t} className="landing-feature">
                <span className="icon"><Icon size={20} /></span>
                <h3>{t}</h3>
                <p>{d}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section landing-principles" aria-label="What it is and is not">
          <div className="grid grid-3" data-reveal-stagger>
            <div className="card card-pad card-accent"><b>What it is</b><p className="small muted">An investigation workspace for safety professionals, built on public evidence and your own data.</p></div>
            <div className="card card-pad card-accent warn"><b>What it is not</b><p className="small muted">Not a case-processing system, and it does not make clinical or regulatory decisions.</p></div>
            <div className="card card-pad card-accent ok"><b>How to trust it</b><p className="small muted">Every figure shows how it was calculated; every statement shows its source; every change is logged.</p></div>
          </div>
        </section>

        <section className="landing-final">
          <h2 data-reveal>Start with one question.</h2>
          <p data-reveal style={{ '--d': '120ms' }}>Set up a workspace for your team, invite reviewers, and have your first brief in minutes.</p>
          <div className="landing-cta" data-reveal style={{ '--d': '220ms' }}>
            <Link to={primary.to} className="btn btn-primary btn-lg">{primary.label}<ArrowRight size={17} /></Link>
            {!user && <Link to="/login" className="btn btn-lg btn-on-dark">Sign in</Link>}
          </div>
        </section>
      </main>

      <footer className="landing-foot">
        <FitWordmark text="PharmacoRAG" />
        <div className="landing-foot-row">
          <span>Evidence from FDA adverse event reports, US product labels, PubMed, Europe PMC, CDSCO/PvPI actions and your organisation’s data.</span>
          <span>Supports decisions; it does not make them.</span>
        </div>
      </footer>
    </div>
  );
}

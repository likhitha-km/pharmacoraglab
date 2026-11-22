import React from 'react';
import { FileSpreadsheet, Telescope, SearchX, BookOpenText, Calculator, Scale, PenLine, ListChecks, ShieldCheck, MessageCircleQuestion } from 'lucide-react';
import '../agent-team.css';

/** The investigation team, in the order the coordinator runs them (mirrors server/src/agents/team.js). */
export const AGENTS = [
  [FileSpreadsheet, 'Case analyst', 'Counts and profiles reported cases from the FDA database and your organisation’s own data.'],
  [Telescope, 'Literature & label scout', 'Searches published studies, product labels and regulatory actions, and screens what it finds.'],
  [SearchX, 'Counter-evidence agent', 'Runs extra searches for evidence against the link, so disagreement is never missed.'],
  [BookOpenText, 'Full-text reader', 'Reads the full article of free-to-read studies, not just the abstract.'],
  [Calculator, 'Statistician', 'Calculates every figure with fixed, tested methods and notes data-quality issues.'],
  [Scale, 'Evidence assessor', 'Judges whether each source supports, contradicts or is inconclusive.'],
  [PenLine, 'Writer', 'Drafts the brief from the figures and source passages, citing every sentence.'],
  [ListChecks, 'Fact-checker', 'Checks every statement and figure against its source and removes what is unsupported.'],
  [ShieldCheck, 'Safety reviewer', 'Checks the wording and suggests a priority, with its reasons, for your experts.'],
];

/** The nine agents as a numbered grid, with how they work together underneath. */
export default function AgentTeam() {
  return (
    <>
      <ol className="agent-team" data-reveal-stagger>
        {AGENTS.map(([Icon, name, job], i) => (
          <li key={name} className="agent-card">
            <div className="agent-card-top">
              <span className="agent-icon"><Icon size={19} /></span>
              <span className="agent-n">{String(i + 1).padStart(2, '0')}</span>
            </div>
            <h3>{name}</h3>
            <p>{job}</p>
          </li>
        ))}
      </ol>
      <div className="agent-notes" data-reveal>
        <p><b>One coordinator, one job each.</b> The agents run in order on every investigation. Each one’s actions are recorded and shown live, then kept in History under “What each agent did”.</p>
        <p><b>Numbers are never written by an agent.</b> Every figure comes from a fixed calculation, and limits on searches and steps keep each run predictable.</p>
        <p className="agent-followup"><MessageCircleQuestion size={16} /><span><b>Plus a follow-up agent.</b> After a run, ask a follow-up question on the brief. It searches the evidence, case figures and new literature, and answers with sources.</span></p>
      </div>
    </>
  );
}

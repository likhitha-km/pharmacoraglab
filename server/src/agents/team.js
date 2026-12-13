/**
 * The investigation team. Each step of a run is carried out by one named agent with one job;
 * the coordinator (pipeline/orchestrator.js) runs them in order and records every hand-off.
 * Figures are always calculated by fixed methods — agents never produce numbers themselves.
 */
export const TEAM = {
  cases: { name: 'Case analyst', job: 'Counts and profiles reported cases from the FDA database and your organisation’s data.' },
  evidence: { name: 'Literature & label scout', job: 'Searches published studies, product labels and regulatory actions.' },
  counter: { name: 'Counter-evidence agent', job: 'Plans extra searches for evidence against or limiting the association.' },
  reading: { name: 'Full-text reader', job: 'Reads the full text of open-access studies, not just the abstract.' },
  analysis: { name: 'Statistician', job: 'Calculates reporting figures with fixed, tested methods.' },
  reproduce: { name: 'Reproducibility auditor', job: 'Re-calculates every ratio with a second, independent implementation in an isolated sandbox.' },
  weighing: { name: 'Evidence assessor', job: 'Judges whether each source supports, contradicts or is inconclusive.' },
  writing: { name: 'Writer', job: 'Drafts the brief from the figures and source passages.' },
  checking: { name: 'Fact-checker', job: 'Checks every statement and figure against its cited source.' },
  review: { name: 'Safety reviewer', job: 'Final wording check and suggested priority with reasons.' },
};

/** Collects an agent's actions for the timeline and the run record. */
export function actionLog(onAction) {
  const actions = [];
  const log = (action, detail) => { const a = { at: new Date().toISOString(), action, detail }; actions.push(a); onAction?.(a); };
  return { actions, log };
}

import React, { useState } from 'react';
import { GitCompare, Eye, RefreshCw, FileClock } from 'lucide-react';
import { api } from '../../api.js';
import { Badge, Button, Card, Empty, Field, useAction, useLoad, fmtDateTime, timeAgo } from '../../components/ui.jsx';

const TRIGGER = { manual: 'Run', watch: 'Automatic check', rerun: 'Re-run' };
const RUNSTATUS = { completed: ['Completed', 'ok'], partial: ['Completed — some sources missing', 'warn'], failed: ['Failed', 'danger'], cancelled: ['Stopped', ''], running: ['Running', 'accent'] };
const stanceWord = { supporting: 'supporting', contradicting: 'contradicting', inconclusive: 'inconclusive' };

function Diff({ d }) {
  if (!d) return <p className="small muted">First run — nothing to compare with.</p>;
  if (!d.total) return <p className="small muted">No changes since run {d.comparedWithRun}.</p>;
  return (
    <div className="stack-sm small">
      <div className="muted">Compared with run {d.comparedWithRun}:</div>
      {d.metricChanges.map((m, i) => <div key={i}>• {m.label}: <span className="diff-removed">{m.from}</span> → <span className="diff-added">{m.to}</span></div>)}
      {d.added.map((a, i) => <div key={`a${i}`} className="diff-added">+ New {a.kind === 'literature' ? 'study' : 'source'}: {a.title}{a.stance && a.stance !== 'inconclusive' ? ` (${stanceWord[a.stance]})` : ''}</div>)}
      {d.removed.map((a, i) => <div key={`r${i}`} className="diff-removed">− No longer found: {a.title}</div>)}
      {d.updatedSource.map((a, i) => <div key={`u${i}`}>~ Source updated: {a.title}</div>)}
      {d.changedStance.map((a, i) => <div key={`s${i}`}>~ {a.title}: now {stanceWord[a.to]} (was {stanceWord[a.from]})</div>)}
    </div>
  );
}

export default function HistoryTab({ inv, onViewVersion, reload, onStarted }) {
  const runs = useLoad(`/investigations/${inv.id}/runs`, [inv.current_run_id, inv.watch_last_at]);
  const briefs = useLoad(`/investigations/${inv.id}/briefs`, [inv.current_brief_version]);
  const [every, setEvery] = useState(inv.watch_every_days || 7);
  const [run, busy] = useAction();
  const watch = (enabled) => run(async () => { await api.post(`/investigations/${inv.id}/watch`, { enabled, everyDays: Number(every) }); await reload(); }, enabled ? 'Automatic checks turned on' : 'Automatic checks turned off');
  const checkNow = () => run(async () => { const r = await api.post(`/investigations/${inv.id}/check-now`); onStarted?.(r.runId); }, 'Checking for new information');
  return (
    <div className="split">
      <div className="stack stack-lg">
        <Card icon={GitCompare} title="Runs and what changed">
          {!runs.data?.length ? <Empty title="Not run yet" /> : (
            <div className="stack" style={{ gap: 14 }}>{runs.data.map((r) => (
              <div key={r.id} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 12 }}>
                <div className="spread"><div className="row"><b>{TRIGGER[r.trigger] || 'Run'} {r.run_number}</b><Badge tone={RUNSTATUS[r.status]?.[1]}>{RUNSTATUS[r.status]?.[0] || r.status}</Badge>{r.id === inv.current_run_id && <Badge tone="accent">Used in current brief</Badge>}</div>
                  <span className="tiny muted">{fmtDateTime(r.started_at)}{r.started_by ? ` · ${r.started_by}` : ''}</span></div>
                <div className="small muted" style={{ margin: '2px 0 6px' }}>{r.scope} · plan version {r.plan_version}</div>
                {['completed', 'partial'].includes(r.status) && <Diff d={r.diff} />}
                {r.steps?.some((st) => st.agent) && (
                  <details className="agent-log">
                    <summary>What each agent did</summary>
                    <ol>{r.steps.filter((st) => st.agent).map((st) => (
                      <li key={st.key} className={`agent-log-${st.status}`}>
                        <b>{st.agent}</b> <span className="muted">— {st.detail || st.label}</span>
                        {st.actions?.length > 0 && <ul>{st.actions.map((a, i) => <li key={i}>{a.action}: {a.detail}</li>)}</ul>}
                      </li>
                    ))}</ol>
                    {r.agents?.counter?.searches?.length > 0 && <p className="tiny muted">The counter-evidence searches are saved with this run, so automatic re-checks repeat exactly the same searches.</p>}
                  </details>
                )}
                {r.fingerprint && <div className="tiny muted" style={{ marginTop: 4 }}>Record fingerprint <span className="mono">{r.fingerprint.slice(0, 16)}</span> — identical fingerprints mean identical evidence and figures.</div>}
              </div>
            ))}</div>
          )}
        </Card>
      </div>
      <div className="stack stack-lg">
        <Card icon={RefreshCw} title="Automatic re-check">
          <p className="small muted" style={{ marginBottom: 10 }}>Re-check this question on a schedule. You and the team are notified when new reports, studies or regulatory actions change the picture. Reviewed briefs are never changed automatically.</p>
          {inv.access.canWatch ? (
            <div className="stack-sm">
              <Field label="Check every"><select className="select" value={every} onChange={(e) => setEvery(e.target.value)}>{[1, 7, 14, 30, 90].map((d) => <option key={d} value={d}>{d === 1 ? 'day' : `${d} days`}</option>)}</select></Field>
              <div className="row-wrap">
                {inv.watch_enabled ? <Button busy={busy} onClick={() => watch(false)}>Turn off</Button> : <Button variant="primary" busy={busy} onClick={() => watch(true)} disabled={!inv.plan_confirmed_at}>Turn on</Button>}
                {inv.watch_enabled && <Button busy={busy} onClick={() => watch(true)}>Save interval</Button>}
                <Button busy={busy} icon={RefreshCw} onClick={checkNow} disabled={!inv.plan_confirmed_at || inv.run_state === 'running'}>Check now</Button>
              </div>
              {inv.watch_last_at && <p className="tiny muted">Last checked {timeAgo(inv.watch_last_at)}</p>}
            </div>
          ) : <p className="small">{inv.watch_enabled ? `Checked every ${inv.watch_every_days} days.` : 'Not set up.'}</p>}
        </Card>
        <Card icon={FileClock} title="Brief versions">
          {!briefs.data?.length ? <p className="small muted">No versions yet.</p> : (
            <div className="stack-sm">{briefs.data.map((b) => (
              <div key={b.version} className="spread small">
                <div><b>Version {b.version}</b> <span className="muted">· {b.origin === 'reviewer' ? `edited by ${b.created_by}` : 'prepared from a run'}</span><div className="tiny muted">{b.change_note} · {fmtDateTime(b.created_at)}</div></div>
                <Button size="sm" variant="ghost" icon={Eye} onClick={() => onViewVersion(b.version)} aria-label={`View version ${b.version}`} />
              </div>
            ))}</div>
          )}
        </Card>
      </div>
    </div>
  );
}

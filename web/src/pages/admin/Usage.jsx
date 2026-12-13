import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Download, User, Users, Building2, Coins, Cpu, KeyRound, FolderSearch, Lock, FileSpreadsheet, Sheet } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useLoad, Card, Loading, ErrorState, Button, Dropdown, useAction, timeAgo } from '../../components/ui.jsx';
import RevealHeading from '../../components/motion/RevealHeading.jsx';
import { Figures, StackedBars, Columns, RankBars, DataTable } from '../../components/charts/ReportCharts.jsx';
import '../../reports.css';

/* Role-based: everyone sees their own usage; organisation admins and safety leads (usage.view)
   also see the organisation by month, person, investigation, model and agent access. */
const money = (n) => (n == null ? '—' : n > 0 && n < 0.01 ? `$${Number(n).toFixed(4)}` : `$${Number(n).toFixed(2)}`); // fractions of a cent stay visible
const big = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n ?? 0));
const monthLabel = (k) => new Date(`${k}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

export default function Usage() {
  const { can } = useAuth();
  const [months, setMonths] = useState(6);
  const { data, error, loading, reload } = useLoad(`/org/usage?months=${months}`, [months]);
  const [run, busy] = useAction();
  const full = can('usage.view');
  const canDownload = full || can('report.export');
  const download = (format) => run(() => api.download(`/org/usage/export?format=${format}&months=${months}`), 'Download started');

  if (error) return <div className="content"><ErrorState error={error} onRetry={reload} /></div>;
  if (!data) return <div className="content"><Loading lines={8} /></div>;
  const me = data.mine;
  const o = data.organisation;

  return (
    <div className="content reports-page" style={{ maxWidth: 1180 }}>
      <div className="page-head">
        <div>
          <RevealHeading as="h1" text={full ? 'Usage' : 'Your usage'} />
          <p data-reveal="fade" style={{ '--d': '220ms' }}>{full ? 'How much your organisation is using PharmacoRAG: by month, person, investigation, model and agent access.' : 'How much you have used PharmacoRAG.'}</p>
        </div>
        <div className="row">
          <div className="seg" role="radiogroup" aria-label="Period">
            {[3, 6, 12].map((m) => <button key={m} type="button" role="radio" aria-checked={months === m} className={months === m ? 'on' : ''} onClick={() => setMonths(m)}>{m} months</button>)}
          </div>
          {canDownload && (
            <Dropdown trigger={({ toggle }) => <Button icon={Download} busy={busy} onClick={toggle}>Download</Button>}>
              <button onClick={() => download('xlsx')}><FileSpreadsheet size={15} />Excel{full ? ', a sheet per table' : ''}</button>
              <button onClick={() => download('csv')}><Sheet size={15} />CSV</button>
            </Dropdown>
          )}
        </div>
      </div>
      <p className="rep-scope small muted" style={{ opacity: loading ? 0.6 : 1 }}>Since {new Date(`${data.since}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} · {full ? 'whole organisation' : 'your own usage'}</p>

      <div className="stack stack-lg">
        <Card icon={User} title="You">
          <Figures figures={[
            { key: 'inv', label: 'Investigations you own', value: me.investigations.owned },
            { key: 'runs', label: 'Runs you started', value: me.runs.started },
            { key: 'auto', label: 'Automatic re-checks of yours', value: me.runs.automaticChecks },
            { key: 'fu', label: 'Follow-up questions', value: me.followUps },
            { key: 'req', label: 'Language-model requests', value: me.model.requests },
            { key: 'usd', label: 'Estimated cost', value: me.estimatedUsd, display: money(me.estimatedUsd) },
            { key: 'dl', label: 'Downloads', value: me.downloads },
            { key: 'tok', label: 'Active agent tokens', value: me.agentTokens.active },
          ]} />
        </Card>

        {!o ? (
          <p className="small muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Lock size={14} />Organisation-wide usage (by month, person, investigation, model and agent access) is shown to organisation admins and safety leads.</p>
        ) : (
          <>
            <Card icon={Building2} title="Organisation">
              <Figures figures={[
                { key: 'inv', label: `Investigations (${o.totals.open} open)`, value: o.totals.investigations },
                { key: 'mem', label: 'Active members', value: o.totals.members },
                { key: 'runs', label: 'Runs in the period', value: o.totals.runs },
                { key: 'auto', label: 'Automatic re-checks', value: o.totals.automaticChecks },
                { key: 'fu', label: 'Follow-up questions', value: o.totals.followUps },
                { key: 'usd', label: 'Estimated cost', value: o.totals.estimatedUsd, display: money(o.totals.estimatedUsd) },
                { key: 'cpr', label: 'Typical cost per run', value: o.totals.costPerRun, display: money(o.totals.costPerRun) },
                { key: 'tok', label: 'Tokens in / out', value: o.totals.inputTokens, display: `${big(o.totals.inputTokens)} / ${big(o.totals.outputTokens)}` },
                { key: 'watch', label: 'Watched questions', value: o.totals.watched },
                { key: 'cases', label: 'Uploaded cases', value: o.totals.cases },
                { key: 'docs', label: 'Documents', value: o.totals.documents },
                { key: 'dl', label: 'Downloads', value: o.totals.downloads },
              ]} />
            </Card>
            <div className="rep-grid">
              <div className="rep-cell">
                <Card icon={CalendarDays} title="Runs per month">
                  <StackedBars unit="month" data={o.months.map((m) => ({ period: `${m.month}-01`, manual: m.runs - m.automaticChecks, auto: m.automaticChecks }))}
                    series={[{ key: 'manual', label: 'Started by people' }, { key: 'auto', label: 'Automatic re-checks' }]} height={220} />
                </Card>
              </div>
              <div className="rep-cell">
                <Card icon={Coins} title="Language-model requests per month">
                  <Columns data={o.months.map((m) => ({ key: m.month, label: monthLabel(m.month), value: m.requests }))} name="Requests" height={244} />
                </Card>
              </div>
            </div>
            <Card icon={CalendarDays} title="By month">
              <DataTable rows={o.months.map((m) => ({ Month: monthLabel(m.month), 'Opened': m.investigations, Runs: m.runs, 'Automatic': m.automaticChecks, Failed: m.failedRuns,
                'Follow-ups': m.followUps, 'Signed off': m.signedOff, 'Active people': m.activePeople, Downloads: m.downloads, 'Model requests': m.requests, 'Cost (USD)': m.estimatedUsd }))} />
            </Card>
            <Card icon={Users} title="By person" pad={false}>
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Person</th><th>Last sign-in</th><th className="num">Open</th><th className="num">Runs</th><th className="num">Follow-ups</th><th className="num">Review decisions</th><th className="num">Model requests</th><th className="num">Cost</th><th className="num">Downloads</th></tr></thead>
                <tbody>{o.people.map((p) => (
                  <tr key={p.email}><td className="small"><b>{p.name}</b><div className="tiny muted">{p.role} · {p.email}</div></td><td className="small muted">{p.lastSignIn ? timeAgo(p.lastSignIn) : 'Never'}</td>
                    <td className="num">{p.openInvestigations}</td><td className="num">{p.runs}</td><td className="num">{p.followUps}</td><td className="num">{p.reviewDecisions}</td><td className="num">{p.requests}</td><td className="num">{money(p.estimatedUsd)}</td><td className="num">{p.downloads}</td></tr>
                ))}</tbody>
              </table></div>
            </Card>
            <div className="rep-grid">
              <div className="rep-cell is-wide">
                <Card icon={FolderSearch} title="Investigations with the most runs and cost" pad={false}>
                  {o.investigations.length ? (
                    <div className="table-wrap"><table className="table">
                      <thead><tr><th>Investigation</th><th>Owner</th><th className="num">Runs</th><th className="num">Automatic</th><th className="num">Model requests</th><th className="num">Cost</th></tr></thead>
                      <tbody>{o.investigations.map((i) => (
                        <tr key={i.id}><td className="small"><Link to={`/investigations/${i.id}`}><b>{i.ref}</b></Link><div className="tiny muted truncate" style={{ maxWidth: 420 }}>{i.title}</div></td><td className="small">{i.owner}</td>
                          <td className="num">{i.runs}</td><td className="num">{i.automaticChecks}</td><td className="num">{i.requests}</td><td className="num">{money(i.estimatedUsd)}</td></tr>
                      ))}</tbody>
                    </table></div>
                  ) : <p className="small muted card-pad" style={{ margin: 0 }}>No runs in this period.</p>}
                </Card>
              </div>
              <div className="rep-cell">
                <Card icon={Cpu} title="Language models used">
                  <RankBars data={o.models.map((m) => ({ key: m.model, label: m.model.split('/').pop(), value: m.requests }))} valueLabel="requests" emptyText="No language-model requests in this period (briefs were built by fixed rules)." />
                </Card>
              </div>
              <div className="rep-cell">
                <Card icon={KeyRound} title="Agent access (MCP and A2A)">
                  {o.agents.length ? (
                    <div className="table-wrap"><table className="table">
                      <thead><tr><th>Token</th><th>Owner</th><th>Last used</th><th className="num">Actions</th></tr></thead>
                      <tbody>{o.agents.map((t) => (
                        <tr key={t.prefix}><td className="small"><b>{t.name}</b><div className="tiny muted">{t.prefix}… · {(t.scopes || []).join(', ')}{t.active ? '' : ' · inactive'}</div></td><td className="small">{t.owner}</td><td className="small muted">{t.lastUsed ? timeAgo(t.lastUsed) : 'Never'}</td><td className="num">{t.actions}</td></tr>
                      ))}</tbody>
                    </table></div>
                  ) : <p className="small muted">No agent tokens yet. People create them under Account → Agent access.</p>}
                </Card>
              </div>
            </div>
          </>
        )}
      </div>
      <p className="tiny muted" style={{ marginTop: 12 }}>Estimated costs use the published per-token prices of the language-model service and are indicative. Public sources (openFDA, PubMed, RxNorm) are free.</p>
    </div>
  );
}

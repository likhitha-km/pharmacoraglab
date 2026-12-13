import React from 'react';
import { SearchCheck, Sparkles, Box, Network, PenLine } from 'lucide-react';
import { useLoad, Card, Loading, Badge, timeAgo } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

const TONE = { available: 'ok', unavailable: 'danger', 'not checked recently': 'warn', 'not yet used': '', off: '', starting: 'warn' };
const LABEL = { available: 'Working', unavailable: 'Not reachable', 'not checked recently': 'Not checked recently', 'not yet used': 'Not used yet', off: 'Off', starting: 'Starting up' };

/** Other agents and MCP servers from the Wellknown index that could extend a safety team's work. */
function AgentDirectory() {
  const { data } = useLoad('/agent-access/directory?q=pharmacovigilance%20drug%20safety');
  return (
    <Card icon={Network} title="Agents and tools that could help (Wellknown index)" pad={false}>
      <p className="small muted" style={{ padding: '12px 18px 4px' }}>PharmacoRAG publishes an Agent Card so other agents can find it, and shows related agents and MCP servers from the live Wellknown index. They are listed for information only and are not used by investigations.</p>
      {!data ? <div style={{ padding: '10px 18px' }}><Loading lines={2} /></div>
        : !data.available ? <p className="small muted" style={{ padding: '10px 18px' }}>{data.message}</p>
          : !data.results.length ? <p className="small muted" style={{ padding: '10px 18px' }}>Nothing listed for this topic yet.</p>
            : data.results.map((r) => (
              <div key={r.handle || r.name} className="spread" style={{ padding: '10px 18px', borderTop: '1px solid var(--border)' }}>
                <div className="small"><b>{r.link ? <a href={r.link} target="_blank" rel="noreferrer">{r.name}</a> : r.name}</b>{r.kind ? <span className="tiny muted"> · {r.kind.replace('_', ' ')}</span> : null}
                  {r.summary && <div className="tiny muted truncate" style={{ maxWidth: 600 }}>{r.summary}</div>}</div>
                <Badge tone={r.status === 'live' ? 'ok' : ''}>{r.status === 'live' ? 'Live' : r.claimed ? 'Verified' : 'Listed'}</Badge>
              </div>
            ))}
    </Card>
  );
}

export default function Sources() {
  const { data, loading } = useLoad('/sources/status');
  return (
    <div className="content" style={{ maxWidth: 860 }}>
      <div className="page-head"><div><RevealHeading as="h1" text="Source status" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Where evidence comes from, and whether each source is currently reachable. If a source is down during an investigation, the brief says so.</p></div></div>
      {loading && !data ? <Loading /> : (
        <div className="stack stack-lg">
          <Card pad={false}>
            {data.sources.map((s, i, all) => (
              <div key={s.key} className="spread" style={{ padding: '12px 18px', borderBottom: i < all.length - 1 ? '1px solid var(--border)' : 0 }}>
                <div><b>{s.label}</b><div className="tiny muted">{s.detail || (s.lastSuccess ? `Last used successfully ${timeAgo(s.lastSuccess)}` : 'Used when an investigation needs it')}{s.lastProblem ? ` · last problem ${timeAgo(s.lastProblem)}` : ''}</div></div>
                <Badge tone={TONE[s.status]}>{LABEL[s.status] || s.status}</Badge>
              </div>
            ))}
          </Card>
          <Card icon={SearchCheck} title="Written summaries and checking">
            <div className="spread"><p className="small">{data.writing.note}</p><Badge tone={TONE[data.writing.status]}>{LABEL[data.writing.status]}</Badge></div>
          </Card>
          {data.writingProvider && (
            <Card icon={PenLine} title="Language model">
              <p className="small">{data.writingProvider} drafts summaries and checks statements. It never calculates figures.</p>
            </Card>
          )}
          {data.reproducibility && (
            <Card icon={Box} title="Independent re-calculation">
              <div className="spread"><p className="small">{data.reproducibility.note}</p><Badge tone={data.reproducibility.mode === 'off' ? '' : 'ok'}>{{ sandcovery: 'Isolated sandbox', local: 'On this server', off: 'Off' }[data.reproducibility.mode]}</Badge></div>
            </Card>
          )}
          <AgentDirectory />
          <Card icon={Sparkles} title="Search by meaning">
            <div className="spread"><p className="small">Finds passages that mean the same thing even when the words differ. It runs inside PharmacoRAG, so your text is never sent elsewhere for searching.</p><Badge tone={TONE[data.meaningSearch]}>{LABEL[data.meaningSearch]}</Badge></div>
          </Card>
          <p className="small muted">Public sources: US FDA adverse event reports and product labels (public domain), PubMed and Europe PMC (abstracts), the US National Library of Medicine’s drug name list, and a curated record of India’s CDSCO/PvPI actions and WHO alerts, each linked to the official notice. WHO’s global database (VigiBase) is not openly available to software and is not used.</p>
        </div>
      )}
    </div>
  );
}

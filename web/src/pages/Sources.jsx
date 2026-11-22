import React from 'react';
import { SearchCheck, Sparkles } from 'lucide-react';
import { useLoad, Card, Loading, Badge, timeAgo } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

const TONE = { available: 'ok', unavailable: 'danger', 'not checked recently': 'warn', 'not yet used': '', off: '', starting: 'warn' };
const LABEL = { available: 'Working', unavailable: 'Not reachable', 'not checked recently': 'Not checked recently', 'not yet used': 'Not used yet', off: 'Off', starting: 'Starting up' };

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
          <Card icon={Sparkles} title="Search by meaning">
            <div className="spread"><p className="small">Finds passages that mean the same thing even when the words differ. It runs inside PharmacoRAG, so your text is never sent elsewhere for searching.</p><Badge tone={TONE[data.meaningSearch]}>{LABEL[data.meaningSearch]}</Badge></div>
          </Card>
          <p className="small muted">Public sources: US FDA adverse event reports and product labels (public domain), PubMed and Europe PMC (abstracts), the US National Library of Medicine’s drug name list, and a curated record of India’s CDSCO/PvPI actions and WHO alerts, each linked to the official notice. WHO’s global database (VigiBase) is not openly available to software and is not used.</p>
        </div>
      )}
    </div>
  );
}

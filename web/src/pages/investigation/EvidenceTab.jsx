import React, { useMemo, useState } from 'react';
import { Search, ArchiveX, FileSearch, CircleCheck, CircleX, CircleHelp } from 'lucide-react';

const LANE_ICON = { support: CircleCheck, contra: CircleX, neutral: CircleHelp };
import { Card, Empty, Badge } from '../../components/ui.jsx';
import { STANCE, KIND, EvidenceMeta, useInspector } from './shared.jsx';
import { readable } from '../../components/readable.jsx';

const LANES = [['supporting', 'Supporting'], ['contradicting', 'Contradicting'], ['inconclusive', 'Inconclusive']];
const EMPTY = {
  supporting: 'Nothing in the sources searched supports an association.',
  contradicting: 'No contradicting evidence was found in the sources searched. This does not prove the absence of disagreement.',
  inconclusive: 'No inconclusive items.',
};

export default function EvidenceTab({ data, coverage }) {
  const { open } = useInspector();
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const items = useMemo(() => (data?.items || []).filter((e) => (!kind || e.source_kind === kind) && (!q || `${e.title} ${e.passage}`.toLowerCase().includes(q.toLowerCase()))), [data, kind, q]);
  if (!data?.items?.length && !data?.excluded?.length) return <Empty title="No evidence yet">Evidence appears here after the investigation runs.</Empty>;
  const kinds = [...new Set((data.items || []).map((e) => e.source_kind))];
  return (
    <div className="stack stack-lg">
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <div className="row-wrap">
          <button className={`chip ${!kind ? 'on' : ''}`} onClick={() => setKind('')}>All sources</button>
          {kinds.map((k) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{KIND[k]?.label || k}</button>)}
        </div>
        <div className="search" style={{ maxWidth: 280 }}><Search size={16} /><input placeholder="Filter evidence" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <div className="lanes">
        {LANES.map(([key, label], li) => {
          const list = items.filter((e) => e.stance === key);
          return (
            <div key={key}>
              <div className={`lane-head ${STANCE[key].lane}`} data-reveal style={{ '--i': li }}><span className="row">{(() => { const I = LANE_ICON[STANCE[key].lane]; return I ? <I size={17} strokeWidth={2.4} aria-hidden="true" /> : null; })()}{label}</span><span>{list.length}</span></div>
              <div className="lane-body" data-reveal-stagger style={{ '--stagger-offset': `${li * 90 + 120}ms` }}>
                {list.length === 0 && <p className="small muted" style={{ padding: 8 }}>{EMPTY[key]}</p>}
                {list.map((e) => (
                  <button key={e.ref} className="ev-card" onClick={() => open(e.ref)}>
                    <div className="spread"><span className="cite e" style={{ cursor: 'inherit' }}>{e.ref}</span><span className="tiny muted">{e.study_type}</span></div>
                    <div className="title">{e.title}</div>
                    <div className="finding">{readable(e.metadata?.keyFinding || e.passage)}</div>
                    <div style={{ marginTop: 8 }}><EvidenceMeta e={{ ...e, stance: null }} /></div>
                    {e.stance_reason && <div className="tiny muted" style={{ marginTop: 6 }}>{e.stance_reason}</div>}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {coverage?.length > 0 && (
        <div data-reveal><Card icon={FileSearch} title="Sources searched">
          <div className="stack-sm">{coverage.map((c, i) => (
            <div key={i} className="spread small"><span>{c.source}</span><span className="row"><Badge tone={c.status === 'searched' ? 'ok' : c.status === 'unavailable' ? 'danger' : ''}>{c.status === 'searched' ? 'Searched' : c.status === 'unavailable' ? 'Not reachable' : 'Not selected'}</Badge><span className="muted">{c.detail}</span></span></div>
          ))}</div>
        </Card></div>
      )}
      {data.excluded?.length > 0 && (
        <Card icon={ArchiveX} title={`Set aside (${data.excluded.length})`}>
          <p className="small muted" style={{ marginBottom: 10 }}>These items were found but not used. Each has a reason, so nothing is silently dropped.</p>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Item</th><th>Reason</th></tr></thead>
            <tbody>{data.excluded.map((e) => (
              <tr key={e.ref}><td className="small">{e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> : e.title}<div className="tiny muted">{KIND[e.source_kind]?.label} {e.published_at ? `· ${String(e.published_at).slice(0, 10)}` : ''}</div></td><td className="small muted">{e.exclusion_reason}</td></tr>
            ))}</tbody>
          </table></div>
        </Card>
      )}
    </div>
  );
}

import React, { createContext, useContext } from 'react';
import { ExternalLink, BookOpen, FileText, Landmark, Building2, Calculator, Users } from 'lucide-react';
import { Badge, Drawer } from '../../components/ui.jsx';

export const STANCE = {
  supporting: { label: 'Supporting', tone: 'support', lane: 'support' },
  contradicting: { label: 'Contradicting', tone: 'contra', lane: 'contra' },
  inconclusive: { label: 'Inconclusive', tone: '', lane: 'neutral' },
};
export const KIND = {
  literature: { label: 'Published study', icon: BookOpen },
  label: { label: 'Product label', icon: FileText },
  regulatory: { label: 'Regulatory action', icon: Landmark },
  organisation: { label: 'Your document', icon: Building2 },
  case_report: { label: 'Case report', icon: Users },
};
export const QUALITY = {
  higher: { label: 'Stronger design', tone: 'ok' },
  moderate: { label: 'Moderate design', tone: 'outline' },
  lower: { label: 'Weaker design', tone: '' },
  official: { label: 'Official source', tone: 'official' },
  organisation: { label: 'Internal', tone: 'outline' },
};

export const InspectorCtx = createContext({ open: () => {}, evidence: new Map(), metrics: new Map() });
export const useInspector = () => useContext(InspectorCtx);

/** Render text with highlight ranges as <mark>. */
export function Highlighted({ text, ranges = [] }) {
  if (!ranges?.length) return <>{text}</>;
  const out = [];
  let last = 0;
  ranges.forEach(([s, e], i) => {
    if (s > last) out.push(text.slice(last, s));
    out.push(<mark key={i}>{text.slice(s, e)}</mark>);
    last = e;
  });
  out.push(text.slice(last));
  return <>{out}</>;
}

export function CiteChips({ refs = [] }) {
  const { open, evidence, metrics } = useInspector();
  return refs.map((r) => {
    const isFigure = r.startsWith('M');
    const known = isFigure ? metrics.has(r) : evidence.has(r);
    const title = isFigure ? metrics.get(r)?.label : evidence.get(r)?.title;
    return <button key={r} className={`cite ${isFigure ? 'm' : 'e'}`} title={known ? `${title} — click to see the source` : 'Source'} onClick={() => open(r)} aria-label={`Source ${r}${title ? `: ${title}` : ''}`}>{r}</button>;
  });
}

export function EvidenceMeta({ e }) {
  const K = KIND[e.source_kind] || KIND.literature;
  const st = STANCE[e.stance];
  return (
    <div className="row-wrap">
      <Badge tone="outline"><K.icon size={12} />{K.label}</Badge>
      {e.included && st && <Badge tone={st.tone}>{st.label}</Badge>}
      {e.quality_tier && QUALITY[e.quality_tier] && <Badge tone={QUALITY[e.quality_tier].tone}>{QUALITY[e.quality_tier].label}</Badge>}
      {e.metadata?.foundBy && <Badge tone="outline" title="Found by extra searches for evidence against or limiting the association">Found by the counter-evidence agent</Badge>}
      {e.metadata?.fullText && <Badge tone="ok" title={`Full text read: ${e.metadata.fullText.section}`}>Full text read</Badge>}
      {e.published_at && <span className="tiny muted">{String(e.published_at).slice(0, 10)}</span>}
    </div>
  );
}

export function InspectorDrawer({ refId, evidence, metrics, onClose, onComment }) {
  if (!refId) return null;
  if (refId.startsWith('M')) {
    const m = metrics.get(refId);
    if (!m) return <Drawer title="Figure not found" onClose={onClose}><p className="muted">This figure is not part of the current run.</p></Drawer>;
    return (
      <Drawer title={m.label} subtitle={<span className="row"><Calculator size={13} />Calculated figure · {m.id}</span>} onClose={onClose}
        actions={onComment && <button className="btn btn-sm" onClick={() => onComment({ type: 'figure', id: m.id })}>Comment</button>}>
        <div className="stack">
          <div className="metric" style={{ cursor: 'default' }}><div className="label">Value</div><div className="value">{m.display}</div></div>
          <div><h4 style={{ marginBottom: 6 }}>How this was calculated</h4><p>{m.explanation}</p></div>
          <dl className="kv">
            <dt>Method</dt><dd>{m.method}</dd>
            <dt>Method version</dt><dd>{m.methodVersion}</dd>
            {m.inputs && ['a', 'b', 'c', 'd'].every((k) => k in m.inputs) && <>
              <dt>Comparison table</dt><dd>
                <table className="table" style={{ fontSize: 12.5 }}><thead><tr><th></th><th>This reaction</th><th>Other reactions</th></tr></thead><tbody>
                  <tr><td>This medicine</td><td className="num">{Number(m.inputs.a).toLocaleString()}</td><td className="num">{Number(m.inputs.b).toLocaleString()}</td></tr>
                  <tr><td>All other medicines</td><td className="num">{Number(m.inputs.c).toLocaleString()}</td><td className="num">{Number(m.inputs.d).toLocaleString()}</td></tr>
                </tbody></table>
              </dd></>}
            {m.inputs?.retrieved && <><dt>Data retrieved</dt><dd>{new Date(m.inputs.retrieved).toLocaleString()}</dd></>}
            <dt>Input fingerprint</dt><dd className="mono">{m.inputsHash}</dd>
          </dl>
          <p className="small muted">Figures are calculated by fixed, tested methods — never by automated writing — so the same data always gives the same result.</p>
        </div>
      </Drawer>
    );
  }
  const e = evidence.get(refId);
  if (!e) return <Drawer title="Source not found" onClose={onClose}><p className="muted">This source is not part of the current run.</p></Drawer>;
  const md = e.metadata || {};
  const start = md.passageStart;
  return (
    <Drawer title={e.title} subtitle={`${e.ref} · ${e.source_name}`} onClose={onClose}
      actions={onComment && <button className="btn btn-sm" onClick={() => onComment({ type: 'evidence', id: e.ref })}>Comment</button>}>
      <div className="stack">
        <EvidenceMeta e={e} />
        <div><h4 style={{ marginBottom: 6 }}>Passage used</h4><div className="passage"><Highlighted text={e.passage} ranges={e.highlight} /></div>
          {start != null && md.abstract && <p className="tiny muted" style={{ marginTop: 4 }}>Characters {start}–{start + e.passage.length} of the abstract.</p>}</div>
        {e.stance_reason && <div><h4 style={{ marginBottom: 6 }}>Why it was classed as {STANCE[e.stance]?.label.toLowerCase()}</h4><p>{e.stance_reason}</p></div>}
        {md.keyFinding && <div><h4 style={{ marginBottom: 6 }}>Key finding</h4><p>{md.keyFinding}</p></div>}
        {e.quality_reason && <div><h4 style={{ marginBottom: 6 }}>Strength of this kind of evidence</h4><p>{e.study_type}: {e.quality_reason}</p></div>}
        <dl className="kv">
          {md.journal && <><dt>Journal</dt><dd>{md.journal}</dd></>}
          {md.authors && <><dt>Authors</dt><dd>{md.authors}</dd></>}
          {e.published_at && <><dt>Published</dt><dd>{e.published_at}</dd></>}
          {e.jurisdiction && <><dt>Jurisdiction</dt><dd>{e.jurisdiction}</dd></>}
          {md.section && <><dt>Section</dt><dd>{md.section}</dd></>}
          {md.pmid && <><dt>PubMed ID</dt><dd>{md.pmid}</dd></>}
          <dt>Why it was found</dt><dd>{e.retrieval_reason || '—'}</dd>
          <dt>Retrieved</dt><dd>{new Date(e.created_at).toLocaleString()}</dd>
          {e.content_hash && <><dt>Content fingerprint</dt><dd className="mono">{e.content_hash.slice(0, 16)}</dd></>}
        </dl>
        {md.abstract && md.abstract !== e.passage && <details><summary className="small" style={{ cursor: 'pointer' }}>Show the full abstract</summary><p className="passage" style={{ marginTop: 8, fontSize: 14 }}><Highlighted text={md.abstract} ranges={[]} /></p></details>}
        {e.url && <a className="btn" href={e.url} target="_blank" rel="noreferrer"><ExternalLink size={15} />Open the original source</a>}
        {md.fullText?.url && <a className="btn" href={md.fullText.url} target="_blank" rel="noreferrer"><ExternalLink size={15} />Read the full text (free)</a>}
      </div>
    </Drawer>
  );
}

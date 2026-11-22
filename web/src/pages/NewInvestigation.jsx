import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, FileText, Info, LayoutTemplate } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Alert, Button, Card, Field, useLoad, useAction } from '../components/ui.jsx';
import RevealHeading from '../components/motion/RevealHeading.jsx';

const POPULATIONS = [['children', 'Children'], ['elderly', 'Older adults'], ['pregnancy', 'Pregnancy'], ['women', 'Women'], ['men', 'Men']];
const SOURCES = [['cases', 'Reported cases (FDA adverse event reports)'], ['literature', 'Published studies (PubMed / Europe PMC)'], ['labels', 'US product labels'], ['regulatory', 'India regulatory actions and WHO alerts'], ['organisation', 'Your organisation’s data and documents']];

export default function NewInvestigation() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const templates = useLoad('/templates');
  const teams = useLoad('/org/teams');
  const [question, setQuestion] = useState(sp.get('q') || '');
  const [templateId, setTemplateId] = useState(null);
  const [more, setMore] = useState(false);
  const [f, setF] = useState({ geography: '', population: [], dateFrom: '', dateTo: '', sources: Object.fromEntries(SOURCES.map(([k]) => [k, true])), priority: 'normal', dueDate: '', teamId: '', visibility: 'members' });
  const [run, busy] = useAction();
  useEffect(() => { if (sp.get('q')) setQuestion(sp.get('q')); }, [sp]);

  const useTemplate = (t) => {
    setTemplateId(t.id);
    setQuestion(t.question);
    const d = t.defaults || {};
    setF((x) => ({ ...x, geography: d.geography || x.geography, population: d.population || x.population }));
  };
  const toggle = (k, v) => setF((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));
  const placeholder = /\[[^\]]+\]/.test(question);

  const submit = () => run(async () => {
    const filters = { sources: f.sources };
    if (f.geography) filters.geography = f.geography;
    if (f.population.length) filters.population = f.population;
    if (f.dateFrom) filters.dateFrom = f.dateFrom;
    if (f.dateTo) filters.dateTo = f.dateTo;
    const res = await api.post('/investigations', { question, filters, priority: f.priority, dueDate: f.dueDate || null, teamId: f.teamId || null, visibility: f.visibility, templateId });
    nav(`/investigations/${res.id}`);
  });

  if (!can('investigation.create')) return <div className="content"><Alert tone="warn">Your role does not allow starting investigations.</Alert></div>;
  return (
    <div className="content" style={{ maxWidth: 980 }}>
      <div className="page-head"><div><RevealHeading as="h1" text="New investigation" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Describe the safety question in your own words. You will see how it was understood before anything runs.</p></div></div>
      <div className="split split-300">
        <div className="stack stack-lg">
          <Card>
            <Field label="Safety question" hint="Name the medicine (brand or generic) and the reaction. Add a population, country or period if relevant.">
              <textarea className="textarea question-box" value={question} onChange={(e) => setQuestion(e.target.value)} autoFocus
                placeholder="e.g. Is there evidence of severe skin reactions with Tegretol in Indian patients over the last 5 years, and what supports or contradicts it?" />
            </Field>
            {placeholder && <div style={{ marginTop: 10 }}><Alert tone="warn">Replace the parts in [square brackets] with your medicine and reaction.</Alert></div>}
            <button className="btn btn-ghost btn-sm" style={{ marginTop: 12, paddingLeft: 0 }} onClick={() => setMore((m) => !m)}>{more ? <ChevronDown size={14} /> : <ChevronRight size={14} />}Scope, sources and assignment (optional)</button>
            {more && (
              <div className="stack" style={{ marginTop: 10, gap: 14 }}>
                <div className="grid grid-3">
                  <Field label="Country"><select className="select" value={f.geography} onChange={(e) => setF({ ...f, geography: e.target.value })}><option value="">As in the question / worldwide</option><option value="all">Worldwide</option><option value="IN">India</option><option value="US">United States</option><option value="GB">United Kingdom</option></select></Field>
                  <Field label="From"><input type="date" className="input" value={f.dateFrom} onChange={(e) => setF({ ...f, dateFrom: e.target.value })} /></Field>
                  <Field label="To"><input type="date" className="input" value={f.dateTo} onChange={(e) => setF({ ...f, dateTo: e.target.value })} /></Field>
                </div>
                <div><div className="label" style={{ marginBottom: 6 }}>Population</div><div className="row-wrap">{POPULATIONS.map(([k, l]) => <button key={k} className={`chip ${f.population.includes(k) ? 'on' : ''}`} onClick={() => toggle('population', k)}>{l}</button>)}</div></div>
                <div><div className="label" style={{ marginBottom: 6 }}>Sources</div><div className="stack-sm">{SOURCES.map(([k, l]) => (
                  <label key={k} className="checkbox"><input type="checkbox" checked={f.sources[k]} onChange={(e) => setF({ ...f, sources: { ...f.sources, [k]: e.target.checked } })} />{l}</label>
                ))}</div></div>
                <div className="grid grid-3">
                  <Field label="Priority"><select className="select" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></Field>
                  <Field label="Due date"><input type="date" className="input" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
                  <Field label="Who can see it"><select className="select" value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value })}><option value="members">Only people I add</option><option value="team">My team</option><option value="organisation">Everyone in the organisation</option></select></Field>
                </div>
                {f.visibility === 'team' && <Field label="Team"><select className="select" value={f.teamId} onChange={(e) => setF({ ...f, teamId: e.target.value })}><option value="">Choose a team…</option>{(teams.data || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>}
              </div>
            )}
          </Card>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button onClick={() => nav(-1)}>Cancel</Button>
            <Button variant="primary" busy={busy} disabled={question.trim().length < 8 || placeholder} onClick={submit}>Continue to plan</Button>
          </div>
          {busy && <p className="small muted" style={{ textAlign: 'right' }}>Understanding the question and checking how the reaction is reported for this medicine…</p>}
        </div>
        <div className="stack stack-lg">
          <Card icon={LayoutTemplate} title="Start from a template" pad={false}>
            {(templates.data || []).map((t) => (
              <button key={t.id} onClick={() => useTemplate(t)} className="row" style={{ alignItems: 'flex-start', width: '100%', textAlign: 'left', padding: '10px 16px', border: 0, borderBottom: '1px solid var(--border)', background: templateId === t.id ? 'var(--accent-soft)' : 'transparent', cursor: 'pointer' }}>
                <FileText size={15} style={{ marginTop: 3, flex: 'none', color: 'var(--text-3)' }} /><span><span style={{ fontWeight: 550, display: 'block' }}>{t.name}</span><span className="small muted">{t.description}</span></span>
              </button>
            ))}
          </Card>
          <Card>
            <div className="row" style={{ marginBottom: 8 }}><Info size={15} className="muted" /><b className="small">How this works</b></div>
            <ol className="small muted" style={{ paddingLeft: 18, margin: 0, lineHeight: 1.7 }}>
              <li>We show how your question was understood — check and adjust it.</li>
              <li>Cases, studies, labels and regulatory actions are gathered and weighed.</li>
              <li>You get a brief where every statement links to its source, ready for review.</li>
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}

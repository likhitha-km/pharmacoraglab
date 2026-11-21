import React, { useState } from 'react';
import { X, Plus, Pill, Activity, Users, Globe2, CalendarRange, Database, Play, Pencil } from 'lucide-react';
import { api } from '../../api.js';
import { Alert, Badge, Button, Card, Field, useAction } from '../../components/ui.jsx';

const POP = { children: 'Children', elderly: 'Older adults', pregnancy: 'Pregnancy', women: 'Women', men: 'Men' };
const SRC = { cases: 'Reported cases', literature: 'Published studies', labels: 'Product labels', regulatory: 'Regulatory actions', organisation: 'Your organisation’s data' };
const cap = (s) => String(s || '').replace(/\b\w/g, (m) => m.toUpperCase());
const pretty = (t) => t.charAt(0) + t.slice(1).toLowerCase();

function AddInline({ placeholder, onAdd, busy }) {
  const [v, setV] = useState('');
  return (
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV(''); } }}>
      <input className="input" style={{ maxWidth: 260, minHeight: 30, height: 30 }} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} />
      <Button size="sm" icon={Plus} type="submit" busy={busy} disabled={!v.trim()}>Add</Button>
    </form>
  );
}

export default function PlanPanel({ inv, onChanged, onStarted, readOnly }) {
  const plan = inv.plan;
  const [run, busy] = useAction();
  const [editQ, setEditQ] = useState(false);
  const [q, setQ] = useState(inv.question);
  const revise = (edits) => run(async () => { await api.post(`/investigations/${inv.id}/plan`, edits); await onChanged(); });
  const confirm = () => run(async () => { const r = await api.post(`/investigations/${inv.id}/plan/confirm`); onStarted(r.runId); });
  const blocking = !plan.drugs.length;
  const editable = !readOnly && inv.access.canEdit;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Card>
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}>
            <h4 style={{ marginBottom: 6 }}>Question</h4>
            {editQ ? (
              <div className="stack-sm">
                <textarea className="textarea" value={q} onChange={(e) => setQ(e.target.value)} />
                <div className="row"><Button size="sm" variant="primary" busy={busy} onClick={() => revise({ question: q }).then(() => setEditQ(false))}>Re-read question</Button><Button size="sm" onClick={() => setEditQ(false)}>Cancel</Button></div>
              </div>
            ) : <p style={{ fontSize: 15.5 }}>{inv.question}</p>}
          </div>
          {editable && !editQ && <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditQ(true)}>Edit</Button>}
        </div>
        <div className="divider" />
        <div className="row"><b>We will investigate:</b><span>{plan.summary}</span></div>
      </Card>

      {plan.clarifications?.map((c, i) => <Alert key={i} tone="warn" title="Please check">{c.message}</Alert>)}

      <div className="grid grid-2">
        <Card title={<span className="row"><Pill size={16} />Medicine</span>}>
          <div className="stack">
            {plan.drugs.map((d, i) => (
              <div key={i} className="spread">
                <div>
                  <div style={{ fontWeight: 600 }}>{d.display || cap(d.name)}</div>
                  <div className="small muted">{d.mention.toLowerCase() !== d.name.toLowerCase() ? `From “${d.mention}” · ` : ''}{d.matchedBy === 'As written' ? 'Not recognised — used as written' : `Recognised from the ${d.matchedBy.toLowerCase()}`}</div>
                  {d.note && <div className="small muted">{d.note}</div>}
                </div>
                {editable && <Button size="sm" variant="ghost" icon={X} aria-label={`Remove ${d.name}`} onClick={() => revise({ drugs: plan.drugs.filter((_, j) => j !== i).map((x) => x.mention) })} />}
              </div>
            ))}
            {!plan.drugs.length && <p className="muted small">No medicine recognised yet.</p>}
            {editable && plan.drugs.length < 3 && <AddInline placeholder="Add medicine (brand or generic)" busy={busy} onAdd={(v) => revise({ drugs: [...plan.drugs.map((x) => x.mention), v] })} />}
            {plan.comparators?.length > 0 && <div><div className="label" style={{ marginTop: 6 }}>Compared with</div>{plan.comparators.map((c, i) => <div key={i} className="spread"><span>{c.display || cap(c.name)}</span>{editable && <Button size="sm" variant="ghost" icon={X} onClick={() => revise({ comparators: plan.comparators.filter((_, j) => j !== i).map((x) => x.mention) })} />}</div>)}</div>}
            {editable && (plan.comparators?.length || 0) < 2 && plan.drugs.length > 0 && <AddInline placeholder="Compare with another medicine" busy={busy} onAdd={(v) => revise({ comparators: [...(plan.comparators || []).map((x) => x.mention), v] })} />}
          </div>
        </Card>

        <Card title={<span className="row"><Activity size={16} />Reaction</span>}>
          <div className="stack">
            {plan.events.length === 0 && <p className="small muted">No specific reaction — all reported reactions for the medicine will be reviewed.</p>}
            {plan.events.map((e, i) => (
              <div key={i}>
                <div className="spread"><b>{cap(e.phrase)}</b>{editable && <Button size="sm" variant="ghost" icon={X} aria-label={`Remove ${e.phrase}`} onClick={() => revise({ events: plan.events.filter((_, j) => j !== i).map((x) => ({ phrase: x.phrase, terms: x.terms })) })} />}</div>
                <div className="small muted" style={{ margin: '2px 0 6px' }}>Matched to these reported reaction terms{e.validated ? ' (with number of reports for this medicine in scope):' : ':'}</div>
                <div className="row-wrap">
                  {e.terms.map((t) => {
                    const n = e.termCounts?.find((x) => x.term === t)?.reports;
                    return (
                      <span key={t} className="chip on">{pretty(t)}{n != null && <span className="muted">{n.toLocaleString()}</span>}
                        {editable && e.terms.length > 1 && <button aria-label={`Remove ${t}`} onClick={() => revise({ events: plan.events.map((x, j) => ({ phrase: x.phrase, terms: j === i ? x.terms.filter((y) => y !== t) : x.terms })) })}><X size={12} /></button>}
                      </span>
                    );
                  })}
                  {!e.terms.length && <span className="small" style={{ color: 'var(--warn)' }}>No reports found for this reaction with this medicine.</span>}
                </div>
                {e.notReported?.length > 0 && <div className="tiny muted" style={{ marginTop: 6 }}>Not reported for this medicine: {e.notReported.map(pretty).join(', ')}</div>}
              </div>
            ))}
            {editable && <AddInline placeholder="Add reaction (e.g. liver injury)" busy={busy} onAdd={(v) => revise({ events: [...plan.events.map((x) => ({ phrase: x.phrase, terms: x.terms })), v] })} />}
          </div>
        </Card>

        <Card title={<span className="row"><Users size={16} />Population, place and period</span>}>
          <div className="stack">
            <div><div className="label" style={{ marginBottom: 6 }}>Population</div>
              <div className="row-wrap">{Object.entries(POP).map(([k, l]) => (
                <button key={k} disabled={!editable} className={`chip ${plan.population.includes(k) ? 'on' : ''}`} onClick={() => revise({ population: plan.population.includes(k) ? plan.population.filter((p) => p !== k) : [...plan.population, k] })}>{l}</button>
              ))}</div>
              {plan.population.includes('pregnancy') && <p className="tiny muted" style={{ marginTop: 6 }}>Reported cases cannot be filtered by pregnancy; pregnancy-related reaction terms and studies are used instead.</p>}
            </div>
            <div className="grid grid-3">
              <Field label={<span className="row"><Globe2 size={13} />Country</span>}><select className="select" disabled={!editable} value={plan.geography} onChange={(e) => revise({ geography: e.target.value })}><option value="all">Worldwide</option><option value="IN">India</option><option value="US">United States</option><option value="GB">United Kingdom</option></select></Field>
              <Field label={<span className="row"><CalendarRange size={13} />From</span>}><input className="input" type="date" disabled={!editable} defaultValue={plan.window.from} onBlur={(e) => e.target.value !== plan.window.from && revise({ window: { from: e.target.value } })} /></Field>
              <Field label="To"><input className="input" type="date" disabled={!editable} defaultValue={plan.window.to} onBlur={(e) => e.target.value !== plan.window.to && revise({ window: { to: e.target.value } })} /></Field>
            </div>
          </div>
        </Card>

        <Card title={<span className="row"><Database size={16} />Sources to search</span>}>
          <div className="stack-sm">
            {Object.entries(SRC).map(([k, l]) => (
              <label key={k} className="checkbox"><input type="checkbox" disabled={!editable} checked={plan.sources[k] !== false} onChange={(e) => revise({ sources: { [k]: e.target.checked } })} />{l}</label>
            ))}
            <p className="tiny muted" style={{ marginTop: 6 }}>Anything that cannot be reached during the run is listed in the brief as a gap — it is never treated as “nothing found”.</p>
          </div>
        </Card>
      </div>

      {editable && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {busy && <span className="small muted">Updating…</span>}
          <Button variant="primary" icon={Play} busy={busy} disabled={blocking} onClick={confirm}>Confirm plan and run</Button>
        </div>
      )}
      {!editable && <Badge tone="outline">Only the investigation team can change the plan.</Badge>}
    </div>
  );
}

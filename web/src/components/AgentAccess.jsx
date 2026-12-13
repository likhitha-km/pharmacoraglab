import React, { useState } from 'react';
import { Plug, Copy } from 'lucide-react';
import { api } from '../api.js';
import { Alert, Badge, Button, Card, Field, useAction, useLoad, timeAgo, fmtDate } from './ui.jsx';

/**
 * Agent access: personal tokens that let an outside AI agent use PharmacoRAG through MCP or A2A.
 * A token acts for this person, never beyond their role, and only reads or proposes:
 * confirming plans, running, reviewing and approving always stay with people.
 */
export default function AgentAccess() {
  const tokens = useLoad('/agent-access/tokens');
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState(['read']);
  const [created, setCreated] = useState(null);
  const [run, busy] = useAction();
  const d = tokens.data;
  const toggle = (k, on) => setScopes((s) => (on ? [...new Set([...s, k])] : s.filter((x) => x !== k)));
  const create = () => run(async () => {
    const t = await api.post('/agent-access/tokens', { name, scopes });
    setCreated(t); setName(''); await tokens.reload();
  }, 'Agent token created');
  const copy = (text) => navigator.clipboard?.writeText(text);
  const mcpUrl = d?.endpoints?.mcp || '/mcp';
  const snippet = created ? `claude mcp add --transport http pharmacorag ${mcpUrl} \\\n  --header "Authorization: Bearer ${created.token}"` : `claude mcp add --transport http pharmacorag ${mcpUrl}`;
  return (
    <Card icon={Plug} title="Agent access">
      <div className="stack-sm">
        <p className="small muted">Let an AI agent (Claude, an IDE assistant, your own agent) use PharmacoRAG through its MCP server or A2A interface. Public tools — signal screening, counter-evidence searches, labels, India regulatory actions — need no token. A token lets the agent also read your investigations and propose new ones. It acts for you and never beyond your role, and it can never confirm a plan, run, edit, review or approve.</p>
        {d && (
          <div className="tiny muted">MCP endpoint <span className="mono">{d.endpoints.mcp}</span> · A2A <span className="mono">{d.endpoints.a2a}</span> · <a href={d.endpoints.agentCard} target="_blank" rel="noreferrer">Agent Card</a></div>
        )}
        <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <Field label="Token name" hint="Which agent it is for"><input className="input" value={name} placeholder="e.g. Claude Desktop" onChange={(e) => setName(e.target.value)} /></Field>
          <div className="stack-sm" style={{ paddingBottom: 6 }}>
            {(d?.scopes || []).map((s) => (
              <label key={s.key} className="checkbox" title={s.allowed ? undefined : 'Your role does not allow this'}>
                <input type="checkbox" disabled={!s.allowed} checked={scopes.includes(s.key)} onChange={(e) => toggle(s.key, e.target.checked)} />{s.label}
              </label>
            ))}
          </div>
          <Button variant="primary" busy={busy} disabled={name.trim().length < 2 || !scopes.length} onClick={create}>Create token</Button>
        </div>
        {created && (
          <Alert tone="warn" title="Copy this token now — it is shown only once">
            <div className="stack-sm">
              <div className="row"><span className="mono small" style={{ wordBreak: 'break-all' }}>{created.token}</span><Button size="sm" icon={Copy} onClick={() => copy(created.token)}>Copy</Button></div>
              <pre className="mono tiny" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{snippet}</pre>
              <div className="tiny muted">Expires {created.expires_at ? fmtDate(created.expires_at) : 'never'}.</div>
            </div>
          </Alert>
        )}
        {(d?.tokens || []).length > 0 && (
          <div className="stack-sm" style={{ marginTop: 6 }}>
            {d.tokens.map((t) => (
              <div key={t.id} className="spread" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                <div className="small"><b>{t.name}</b> <span className="mono tiny muted">{t.prefix}…</span>
                  <div className="tiny muted">{t.scopes.join(' + ')} · created {timeAgo(t.created_at)} · {t.last_used_at ? `last used ${timeAgo(t.last_used_at)}` : 'not used yet'}{t.expires_at ? ` · expires ${fmtDate(t.expires_at)}` : ''}</div></div>
                {t.revoked_at ? <Badge>Revoked</Badge> : <Button size="sm" variant="danger" busy={busy} onClick={() => run(async () => { await api.del(`/agent-access/tokens/${t.id}`); await tokens.reload(); }, 'Token revoked')}>Revoke</Button>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

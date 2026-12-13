import { config } from '../config.js';

/**
 * Wellknown (https://wellknown.network) — a live index of AI agents, MCP servers and tools.
 * PharmacoRAG publishes its own A2A Agent Card so it can be found there, and reads the index
 * to show safety teams other agents and tools that could extend their work.
 */
const cache = new Map();

async function call(path, init = {}) {
  const res = await fetch(`${config.wellknown.base}${path}`, {
    ...init,
    headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(config.wellknown.apiKey ? { Authorization: `Bearer ${config.wellknown.apiKey}` } : {}), ...(init.headers || {}) },
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || `Wellknown responded ${res.status}`);
  return data;
}

export async function searchDirectory(q, { limit = 8 } = {}) {
  const key = `${q}:${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60e3) return hit.value;
  try {
    const data = await call(`/search?q=${encodeURIComponent(q)}&limit=${limit}`);
    const value = {
      available: true, query: q, source: 'Wellknown agent index', url: `https://wellknown.network/?q=${encodeURIComponent(q)}`,
      results: (data?.results || []).slice(0, limit).map((r) => ({
        handle: r.handle, name: r.name || r.handle, kind: r.kind || null, summary: r.summary || r.description || null,
        status: r.status || null, endpoint: r.primaryEndpointUrl || null, claimed: !!(r.claimVerified || r.claimed), publisher: r.publisherName || null, protocols: r.protocols || [], link: r.handle ? `https://wellknown.network/agents/${encodeURIComponent(r.handle)}` : null,
      })),
    };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (e) {
    return { available: false, query: q, results: [], message: 'The agent directory could not be reached right now.' };
  }
}

/** Ask Wellknown to index PharmacoRAG from its public Agent Card. */
export async function submitAgentCard(cardUrl) {
  return call('/submit', { method: 'POST', body: JSON.stringify({ cardUrl }) });
}

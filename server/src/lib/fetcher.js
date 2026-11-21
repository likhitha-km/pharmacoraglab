import { q, one } from '../db/index.js';
import { config } from '../config.js';
import { sha256, sleep } from './util.js';

/**
 * Fetch JSON from a public source with timeout, polite retries, a shared
 * cache and health tracking. Never throws for "no results" (404 from openFDA).
 */
export class SourceUnavailable extends Error {
  constructor(source, message) { super(message); this.source = source; }
}

const lastCall = new Map();
const MIN_GAP = { openfda: 260, europepmc: 400, rxnav: 60, pubmed: 360 };

async function politeWait(source) {
  const gap = MIN_GAP[source] || 0;
  const prev = lastCall.get(source) || 0;
  const wait = prev + gap - Date.now();
  lastCall.set(source, Math.max(Date.now(), prev + gap));
  if (wait > 0) await sleep(wait);
}

export async function recordHealth(source, ok, latencyMs, error) {
  try {
    if (ok) {
      await q(`INSERT INTO source_health (source, status, last_success_at, latency_ms, checked_at)
               VALUES ($1, 'available', now(), $2, now())
               ON CONFLICT (source) DO UPDATE SET status='available', last_success_at=now(), latency_ms=$2, checked_at=now()`,
      [source, latencyMs]);
    } else {
      await q(`INSERT INTO source_health (source, status, last_error_at, last_error, checked_at)
               VALUES ($1, 'unavailable', now(), $2, now())
               ON CONFLICT (source) DO UPDATE SET status='unavailable', last_error_at=now(), last_error=$2, checked_at=now()`,
      [source, String(error || '').slice(0, 300)]);
    }
  } catch { /* health tracking must never break a request */ }
}

/**
 * @param {string} source  short source key (openfda | europepmc | rxnav)
 * @param {string} url
 * @param {object} opts { cacheHours, emptyOn404, timeoutMs, bypassCache }
 * @returns {Promise<{data:any, cached:boolean, fetchedAt:string}>}
 */
export async function fetchJson(source, url, opts = {}) {
  const { cacheHours = config.cacheHours, emptyOn404 = false, timeoutMs = 20000, bypassCache = false, as = 'json' } = opts;
  const key = `${source}:${sha256(url)}`;
  if (!bypassCache && cacheHours > 0) {
    const hit = await one('SELECT value, fetched_at FROM source_cache WHERE key=$1 AND expires_at > now()', [key]);
    if (hit) return { data: hit.value.data, cached: true, fetchedAt: new Date(hit.fetched_at).toISOString() };
  }
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    await politeWait(source);
    const t0 = Date.now();
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: as === 'json' ? 'application/json' : '*/*', 'User-Agent': 'PharmacoRAG/2.0 (drug safety research)' } });
      clearTimeout(timer);
      if (res.status === 404 && emptyOn404) {
        await recordHealth(source, true, Date.now() - t0);
        const data = null;
        await storeCache(key, data, cacheHours);
        return { data, cached: false, fetchedAt: new Date().toISOString() };
      }
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`status ${res.status}`);
        await sleep(1500 * (attempt + 1) ** 2);
        continue;
      }
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`status ${res.status} ${body.slice(0, 160)}`);
      }
      const data = as === 'json' ? await res.json() : await res.text();
      await recordHealth(source, true, Date.now() - t0);
      await storeCache(key, data, cacheHours);
      return { data, cached: false, fetchedAt: new Date().toISOString() };
    } catch (e) {
      lastErr = e;
      if (String(e.message).startsWith('status 4')) break;
      await sleep(600 * (attempt + 1));
    }
  }
  await recordHealth(source, false, null, lastErr?.message);
  throw new SourceUnavailable(source, lastErr?.message || 'unavailable');
}

async function storeCache(key, data, hours) {
  if (!hours) return;
  try {
    await q(`INSERT INTO source_cache (key, value, fetched_at, expires_at) VALUES ($1, $2, now(), now() + ($3 || ' hours')::interval)
             ON CONFLICT (key) DO UPDATE SET value=$2, fetched_at=now(), expires_at=now() + ($3 || ' hours')::interval`,
    [key, JSON.stringify({ data }), String(hours)]);
  } catch { /* cache is best-effort */ }
}

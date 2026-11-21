import { config } from '../config.js';

/**
 * Local, open-source text embeddings (runs on this server; no text leaves it).
 * If the model cannot be loaded, search falls back to keyword matching only.
 */
let extractor = null;
let loading = null;
let failed = false;
const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

async function load() {
  if (extractor || failed || !config.embeddings.enabled) return extractor;
  if (!loading) {
    loading = (async () => {
      try {
        const { pipeline, env } = await import('@huggingface/transformers');
        env.cacheDir = config.embeddings.cacheDir;
        extractor = await pipeline('feature-extraction', config.embeddings.model, { dtype: 'q8' });
        return extractor;
      } catch (e) {
        failed = true;
        console.warn('[search] meaning-based search unavailable, using keyword search only:', e.message);
        return null;
      }
    })();
  }
  return loading;
}

export function embeddingsReady() { return !!extractor; }
export function warmEmbeddings() { return load(); }

export async function embed(texts, { isQuery = false } = {}) {
  const ex = await load();
  if (!ex) return null;
  const input = texts.map((t) => (isQuery ? QUERY_PREFIX : '') + String(t).slice(0, 2000));
  const out = [];
  for (let i = 0; i < input.length; i += 16) {
    const batch = input.slice(i, i + 16);
    const res = await ex(batch, { pooling: 'cls', normalize: true });
    const [n, d] = res.dims;
    for (let j = 0; j < n; j++) out.push(Array.from(res.data.slice(j * d, (j + 1) * d)));
  }
  return out;
}

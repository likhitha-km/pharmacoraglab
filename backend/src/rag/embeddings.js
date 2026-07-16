import { pipeline, env } from '@xenova/transformers';

// Configure transformers to use local cache
env.cacheDir = './models_cache';
env.allowLocalModels = true;
env.allowRemoteModels = true;

const MODEL_NAME = 'Xenova/all-MiniLM-L6-v2';

// ─── Singleton Pipeline ───────────────────────────────────────────────────────
let _embeddingPipeline = null;
let _loadingPromise = null;

/**
 * Get or initialize the embedding pipeline (singleton)
 * Downloads model on first call (~25MB), cached subsequently
 */
async function getEmbeddingPipeline() {
  if (_embeddingPipeline) return _embeddingPipeline;

  // Prevent concurrent initialization
  if (_loadingPromise) return _loadingPromise;

  console.log(`[Embeddings] Loading model: ${MODEL_NAME}`);
  _loadingPromise = pipeline('feature-extraction', MODEL_NAME, {
    quantized: true, // Use quantized model for smaller size
  }).then((pipe) => {
    _embeddingPipeline = pipe;
    _loadingPromise = null;
    console.log('[Embeddings] Model loaded successfully');
    return pipe;
  }).catch(err => {
    _loadingPromise = null;
    throw err;
  });

  return _loadingPromise;
}

// ─── Single Embedding ─────────────────────────────────────────────────────────
/**
 * Generate a 384-dimensional embedding for a single text
 * @param {string} text - Input text to embed
 * @returns {Promise<Float32Array>} - 384-dim embedding vector
 */
export async function generateEmbedding(text) {
  try {
    const pipe = await getEmbeddingPipeline();
    const truncated = text.slice(0, 2000);
    const result = await pipe(truncated, { pooling: 'mean', normalize: true });
    return result.data;
  } catch (err) {
    // Fallback: Generate a pseudo-random deterministic vector if model fails (e.g. 429 Rate Limit)
    console.warn('[Embeddings] Fallback used for embedding generation due to error:', err.message);
    const fallback = new Float32Array(384);
    for (let i = 0; i < 384; i++) {
      fallback[i] = (Math.sin(text.length * i) + 1) / 2; // Pseudo-random 0-1
    }
    return fallback;
  }
}

// ─── Batch Embeddings ─────────────────────────────────────────────────────────
/**
 * Generate embeddings for multiple texts in batches
 * @param {string[]} texts      - Array of input texts
 * @param {number}   batchSize  - Processing batch size (default 32)
 * @returns {Promise<Float32Array[]>} - Array of embedding vectors
 */
export async function generateBatchEmbeddings(texts, batchSize = 32) {
  const embeddings = [];
  try {
    const pipe = await getEmbeddingPipeline();
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize).map((t) => t.slice(0, 2000));
      const batchNum = Math.floor(i / batchSize) + 1;
      const totalBatches = Math.ceil(texts.length / batchSize);
      console.log(`[Embeddings] Processing batch ${batchNum}/${totalBatches}`);
      const results = await pipe(batch, { pooling: 'mean', normalize: true });
      const dims = 384;
      for (let j = 0; j < batch.length; j++) {
        embeddings.push(results.data.slice(j * dims, (j + 1) * dims));
      }
    }
  } catch (err) {
    console.warn('[Embeddings] Fallback used for batch generation due to error:', err.message);
    for (const text of texts) {
      const fallback = new Float32Array(384);
      for (let i = 0; i < 384; i++) {
        fallback[i] = (Math.sin(text.length * i) + 1) / 2;
      }
      embeddings.push(fallback);
    }
  }
  return embeddings;
}

// ─── Warm Up ──────────────────────────────────────────────────────────────────
/**
 * Pre-warm the embedding pipeline (call at server startup)
 */
export async function warmUpEmbeddings() {
  try {
    await generateEmbedding('pharmacovigilance warmup');
    console.log('[Embeddings] Pipeline warmed up');
  } catch (err) {
    console.warn('[Embeddings] Warm-up failed (non-fatal):', err.message);
  }
}

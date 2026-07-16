import { getOrCreateCollection, deleteCollection, queryCollection, addToCollection, getCollectionCount } from '../services/chromaService.js';

// ─── Collection Definitions ───────────────────────────────────────────────────
export const COLLECTIONS = {
  FAERS_REPORTS: 'faers_reports',
  CDSCO_ALERTS: 'cdsco_alerts',
  DRUG_LABELS: 'drug_labels',
  WHO_VIGIBASE: 'who_vigibase',
};

const COLLECTION_METADATA = {
  [COLLECTIONS.FAERS_REPORTS]: {
    description: 'FDA Adverse Event Reporting System reports',
    source: 'FDA FAERS',
  },
  [COLLECTIONS.CDSCO_ALERTS]: {
    description: 'CDSCO India Drug Safety Alerts',
    source: 'CDSCO India',
  },
  [COLLECTIONS.DRUG_LABELS]: {
    description: 'FDA DailyMed / CDSCO Drug Label Sections',
    source: 'FDA DailyMed / CDSCO',
  },
  [COLLECTIONS.WHO_VIGIBASE]: {
    description: 'WHO VigiAccess Public Summary Data',
    source: 'WHO VigiAccess',
  },
};

// ─── Initialize Collections ───────────────────────────────────────────────────
/**
 * Create all 4 collections if they don't exist
 */
export async function initCollections() {
  console.log('[VectorStore] Initializing collections...');
  const results = {};

  for (const [key, name] of Object.entries(COLLECTIONS)) {
    try {
      await getOrCreateCollection(name, COLLECTION_METADATA[name]);
      const count = await getCollectionCount(name);
      results[name] = { status: 'ready', count };
      console.log(`[VectorStore] Collection "${name}": ${count} documents`);
    } catch (err) {
      results[name] = { status: 'error', error: err.message };
      console.error(`[VectorStore] Failed to init "${name}":`, err.message);
    }
  }

  return results;
}

// ─── Clear Collections ────────────────────────────────────────────────────────
/**
 * Delete and recreate all collections (fresh ingestion)
 */
export async function clearCollections() {
  console.log('[VectorStore] Clearing all collections for fresh index...');
  for (const name of Object.values(COLLECTIONS)) {
    await deleteCollection(name);
  }
  return initCollections();
}

// ─── Add Documents ────────────────────────────────────────────────────────────
/**
 * Add documents to a specific collection
 * @param {string}     collectionName
 * @param {string[]}   documents   - Text content for each document
 * @param {number[][]} embeddings  - Corresponding 384-dim vectors
 * @param {object[]}   metadatas   - Metadata per document
 * @param {string[]}   ids         - Unique IDs per document
 */
export async function addDocuments(collectionName, documents, embeddings, metadatas, ids) {
  // Add in chunks of 100 to avoid memory issues
  const chunkSize = 100;
  let totalAdded = 0;

  for (let i = 0; i < documents.length; i += chunkSize) {
    await addToCollection(
      collectionName,
      documents.slice(i, i + chunkSize),
      embeddings.slice(i, i + chunkSize),
      metadatas.slice(i, i + chunkSize),
      ids.slice(i, i + chunkSize)
    );
    totalAdded += Math.min(chunkSize, documents.length - i);
  }

  return totalAdded;
}

// ─── Query Collection ─────────────────────────────────────────────────────────
/**
 * Query a collection with a vector embedding
 * @param {string}   collectionName
 * @param {number[]} queryEmbedding - 384-dim query vector
 * @param {number}   nResults       - Max results to return
 * @param {object}   whereFilter    - Optional ChromaDB where filter
 * @returns {Promise<object>}       - Formatted results with scores
 */
export async function query(collectionName, queryEmbedding, nResults = 10, whereFilter = null) {
  return queryCollection(collectionName, queryEmbedding, nResults, whereFilter);
}

// ─── Get Collection ───────────────────────────────────────────────────────────
export async function getCollection(name) {
  return getOrCreateCollection(name);
}

// ─── Collection Counts ────────────────────────────────────────────────────────
export async function getAllCollectionCounts() {
  const counts = {};
  for (const name of Object.values(COLLECTIONS)) {
    counts[name] = await getCollectionCount(name);
  }
  return counts;
}

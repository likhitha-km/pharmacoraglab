import { ChromaClient } from 'chromadb';
import dotenv from 'dotenv';
dotenv.config();

// ─── Client Singleton ────────────────────────────────────────────────────────
let _client = null;
let _connected = false;

export function getClient() {
  if (!_client) {
    _client = new ChromaClient({ path: process.env.CHROMA_URL || 'http://localhost:8000' });
  }
  return _client;
}

// ─── Connection Check ────────────────────────────────────────────────────────
export async function checkConnection() {
  try {
    const client = getClient();
    await client.heartbeat();
    _connected = true;
    return true;
  } catch (err) {
    _connected = false;
    console.warn('[ChromaService] Connection failed:', err.message);
    return false;
  }
}

export function isConnected() {
  return _connected;
}

// ─── Collection Management ───────────────────────────────────────────────────
/**
 * Get or create a ChromaDB collection
 * @param {string} name       - Collection name
 * @param {object} metadata   - Optional collection metadata
 * @returns {Promise<object>} - ChromaDB collection object
 */
export async function getOrCreateCollection(name, metadata = {}) {
  const client = getClient();
  try {
    return await client.getOrCreateCollection({
      name,
      metadata: { 'hnsw:space': 'cosine', ...metadata },
    });
  } catch (err) {
    console.error(`[ChromaService] getOrCreateCollection(${name}) error:`, err.message);
    throw err;
  }
}

// ─── Query ───────────────────────────────────────────────────────────────────
/**
 * Query a collection with an embedding vector
 * @param {string}   collectionName  - Collection to query
 * @param {number[]} queryEmbedding  - Query vector (384-dim)
 * @param {number}   nResults        - Number of results
 * @param {object}   whereFilter     - Optional metadata filter
 * @returns {Promise<object>}        - ChromaDB query results
 */
export async function queryCollection(collectionName, queryEmbedding, nResults = 10, whereFilter = null) {
  const client = getClient();
  try {
    const collection = await client.getCollection({ name: collectionName });
    const params = {
      queryEmbeddings: [Array.from(queryEmbedding)],
      nResults,
      include: ['documents', 'metadatas', 'distances', 'embeddings'],
    };
    if (whereFilter && Object.keys(whereFilter).length > 0) {
      params.where = whereFilter;
    }
    return await collection.query(params);
  } catch (err) {
    console.error(`[ChromaService] queryCollection(${collectionName}) error:`, err.message);
    return { ids: [[]], documents: [[]], metadatas: [[]], distances: [[]] };
  }
}

// ─── Add Documents ────────────────────────────────────────────────────────────
/**
 * Add documents to a collection
 * @param {string}   collectionName - Target collection
 * @param {string[]} documents      - Text documents
 * @param {number[][]} embeddings   - Corresponding embedding vectors
 * @param {object[]} metadatas      - Document metadata objects
 * @param {string[]} ids            - Unique document IDs
 */
export async function addToCollection(collectionName, documents, embeddings, metadatas, ids) {
  const client = getClient();
  try {
    const collection = await client.getOrCreateCollection({
      name: collectionName,
      metadata: { 'hnsw:space': 'cosine' },
    });
    await collection.add({
      documents,
      embeddings: embeddings.map((e) => Array.from(e)),
      metadatas,
      ids,
    });
    return { success: true, count: documents.length };
  } catch (err) {
    console.error(`[ChromaService] addToCollection(${collectionName}) error:`, err.message);
    throw err;
  }
}

// ─── Delete Collection ────────────────────────────────────────────────────────
export async function deleteCollection(name) {
  const client = getClient();
  try {
    await client.deleteCollection({ name });
    console.log(`[ChromaService] Deleted collection: ${name}`);
  } catch (err) {
    // Collection may not exist — that's fine
    console.warn(`[ChromaService] Could not delete ${name}: ${err.message}`);
  }
}

// ─── List Collections ─────────────────────────────────────────────────────────
export async function listCollections() {
  const client = getClient();
  try {
    return await client.listCollections();
  } catch (err) {
    console.error('[ChromaService] listCollections error:', err.message);
    return [];
  }
}

// ─── Collection Count ─────────────────────────────────────────────────────────
export async function getCollectionCount(name) {
  const client = getClient();
  try {
    const collection = await client.getCollection({ name });
    return await collection.count();
  } catch {
    return 0;
  }
}

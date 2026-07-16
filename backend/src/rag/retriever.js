import { generateEmbedding } from './embeddings.js';
import { query as queryVectorStore, COLLECTIONS } from './vectorStore.js';

// ─── Hybrid Retriever ─────────────────────────────────────────────────────────

/**
 * Perform hybrid retrieval across multiple ChromaDB collections
 * @param {string}   queryText    - Natural language query
 * @param {string[]} collections  - Collection names to search
 * @param {number}   topK         - Max results per collection
 * @param {number}   threshold    - Min relevance score (0-1, cosine similarity)
 * @returns {Promise<object[]>}   - Sorted, merged, deduplicated chunks
 */
export async function hybridRetrieve(
  queryText,
  collections = Object.values(COLLECTIONS),
  topK = 10,
  threshold = 0.0
) {
  const startTime = Date.now();

  // Generate query embedding once
  const queryEmbedding = await generateEmbedding(queryText);

  // Query all collections in parallel
  const collectionResults = await Promise.allSettled(
    collections.map(async (collectionName) => {
      try {
        const results = await queryVectorStore(collectionName, queryEmbedding, topK);
        return { collectionName, results };
      } catch (err) {
        console.warn(`[Retriever] Failed to query "${collectionName}":`, err.message);
        return { collectionName, results: null };
      }
    })
  );

  // Flatten and normalize results
  const allChunks = [];
  const seenIds = new Set();

  for (const settledResult of collectionResults) {
    if (settledResult.status !== 'fulfilled') continue;
    const { collectionName, results } = settledResult.value;
    if (!results || !results.ids?.[0]) continue;

    const ids = results.ids[0];
    const documents = results.documents[0];
    const metadatas = results.metadatas[0];
    const distances = results.distances[0];

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      // ChromaDB cosine distance: 0 = identical, 2 = opposite
      // Convert to similarity score: 1 - (distance / 2)
      const distance = distances[i] ?? 1;
      const relevanceScore = Math.max(0, 1 - distance / 2);

      if (relevanceScore < threshold) continue;

      allChunks.push({
        id,
        text: documents[i] || '',
        metadata: metadatas[i] || {},
        relevanceScore,
        collection: collectionName,
        source_type: metadatas[i]?.source_type || collectionName,
      });
    }
  }

  // Sort by relevance score descending
  allChunks.sort((a, b) => b.relevanceScore - a.relevanceScore);

  // Take top K across all collections
  const topChunks = allChunks.slice(0, topK);

  const retrievalTime = Date.now() - startTime;
  console.log(
    `[Retriever] Retrieved ${topChunks.length} chunks from ${collections.length} collections in ${retrievalTime}ms`
  );

  return {
    chunks: topChunks,
    totalFound: allChunks.length,
    retrievalTime,
    collectionsSearched: collections,
  };
}

// ─── Drug-Filtered Retrieval ──────────────────────────────────────────────────

/**
 * Retrieve chunks filtered by drug name in metadata
 * @param {string}   queryText  - Natural language query
 * @param {string}   drugName   - Filter by this drug name
 * @param {number}   topK       - Max results
 * @returns {Promise<object>}
 */
export async function retrieveForDrug(queryText, drugName, topK = 10) {
  const queryEmbedding = await generateEmbedding(queryText);
  const whereFilter = { drug: { $eq: drugName } };

  const collectionResults = await Promise.allSettled(
    Object.values(COLLECTIONS).map(async (collectionName) => {
      try {
        const results = await queryVectorStore(collectionName, queryEmbedding, topK, whereFilter);
        return { collectionName, results };
      } catch {
        return { collectionName, results: null };
      }
    })
  );

  const chunks = [];
  for (const settled of collectionResults) {
    if (settled.status !== 'fulfilled' || !settled.value.results?.ids?.[0]) continue;
    const { collectionName, results } = settled.value;

    results.ids[0].forEach((id, i) => {
      const distance = results.distances[0][i] ?? 1;
      chunks.push({
        id,
        text: results.documents[0][i] || '',
        metadata: results.metadatas[0][i] || {},
        relevanceScore: Math.max(0, 1 - distance / 2),
        collection: collectionName,
      });
    });
  }

  chunks.sort((a, b) => b.relevanceScore - a.relevanceScore);
  return { chunks: chunks.slice(0, topK), totalFound: chunks.length };
}

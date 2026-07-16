import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { generateBatchEmbeddings } from '../rag/embeddings.js';
import { addDocuments, COLLECTIONS } from '../rag/vectorStore.js';
import { chunkWHOEntry } from '../rag/chunker.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─── Main Ingestor ────────────────────────────────────────────────────────────
export async function ingestWHO() {
  console.log('\n[WHO] Starting WHO VigiAccess ingestion...');
  const startTime = Date.now();

  const whoPath = join(__dirname, '../data/who_vigiaccess_sample.json');
  let entries = [];
  try {
    entries = JSON.parse(readFileSync(whoPath, 'utf-8'));
    console.log(`[WHO] Loaded ${entries.length} WHO VigiAccess entries`);
  } catch (err) {
    console.error('[WHO] Failed to load who_vigiaccess_sample.json:', err.message);
    return 0;
  }

  const chunks = entries.map((entry) => {
    const chunk = chunkWHOEntry(entry);
    return {
      id: `who_${entry.drug.toLowerCase().replace(/\s+/g, '_')}`,
      text: chunk.text,
      metadata: chunk.metadata,
    };
  });

  if (chunks.length === 0) {
    console.warn('[WHO] No WHO chunks to index');
    return 0;
  }

  // Generate embeddings
  console.log(`[WHO] Generating embeddings for ${chunks.length} WHO entries...`);
  const texts = chunks.map((c) => c.text);
  const embeddings = await generateBatchEmbeddings(texts);

  // Add to ChromaDB
  await addDocuments(
    COLLECTIONS.WHO_VIGIBASE,
    texts,
    embeddings,
    chunks.map((c) => c.metadata),
    chunks.map((c) => c.id)
  );

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`[WHO] Indexed ${chunks.length} WHO VigiAccess entries in ${elapsed}s`);
  return chunks.length;
}

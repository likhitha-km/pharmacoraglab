import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), '../../.env') });

import { checkConnection } from '../services/chromaService.js';
import { initCollections, clearCollections, getAllCollectionCounts } from '../rag/vectorStore.js';
import { warmUpEmbeddings } from '../rag/embeddings.js';
import { ingestFAERS } from './faersIngestor.js';
import { ingestCDSCO } from './cdscoingestor.js';
import { ingestDrugLabels } from './drugLabelIngestor.js';
import { ingestWHO } from './whoIngestor.js';

// ─── WHO VigiAccess Ingestor (inline for simplicity) ──────────────────────────
async function ingestWHOLocal() {
  const { generateBatchEmbeddings } = await import('../rag/embeddings.js');
  const { addDocuments, COLLECTIONS } = await import('../rag/vectorStore.js');
  const { chunkWHOEntry } = await import('../rag/chunker.js');
  const { fileURLToPath } = await import('url');
  const { dirname, join } = await import('path');
  const { readFileSync } = await import('fs');

  const __d = dirname(fileURLToPath(import.meta.url));
  const whoPath = join(__d, '../data/who_vigiaccess_sample.json');

  console.log('\n[WHO] Starting WHO VigiAccess ingestion...');
  const startTime = Date.now();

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

  if (chunks.length === 0) return 0;

  const texts = chunks.map((c) => c.text);
  const embeddings = await generateBatchEmbeddings(texts);

  await addDocuments(
    COLLECTIONS.WHO_VIGIBASE,
    texts,
    embeddings,
    chunks.map((c) => c.metadata),
    chunks.map((c) => c.id)
  );

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`[WHO] Indexed ${chunks.length} WHO entries in ${elapsed}s`);
  return chunks.length;
}

// ─── Main Index Builder ───────────────────────────────────────────────────────
export async function buildIndex() {
  console.log('\n========================================');
  console.log('  PharmacoRAG — Index Builder');
  console.log('========================================\n');

  const globalStart = Date.now();

  // Step 1: Check ChromaDB connection
  console.log('[IndexBuilder] Checking ChromaDB connection...');
  const connected = await checkConnection();
  if (!connected) {
    throw new Error(
      'ChromaDB is not running. Please start it with: docker-compose up -d'
    );
  }
  console.log('[IndexBuilder] ChromaDB connected\n');

  // Step 2: Warm up embeddings model
  console.log('[IndexBuilder] Warming up embedding model...');
  await warmUpEmbeddings();

  // Step 3: Clear and reinitialize collections
  console.log('[IndexBuilder] Clearing collections for fresh index...');
  await clearCollections();

  // Step 4: Run all ingestors
  const counts = {};

  const logCurrentCounts = async (step) => {
    const currentCounts = await getAllCollectionCounts();
    console.log(`[IndexBuilder] Vectors in ChromaDB after ${step}:`, currentCounts);
  };

  try {
    counts.faers = await ingestFAERS();
    await logCurrentCounts('FAERS');
  } catch (err) {
    console.error('[IndexBuilder] FAERS ingestion failed:', err.message);
    counts.faers = 0;
  }

  try {
    counts.cdsco = await ingestCDSCO();
    await logCurrentCounts('CDSCO');
  } catch (err) {
    console.error('[IndexBuilder] CDSCO ingestion failed:', err.message);
    counts.cdsco = 0;
  }

  try {
    counts.labels = await ingestDrugLabels();
    await logCurrentCounts('Labels');
  } catch (err) {
    console.error('[IndexBuilder] Drug label ingestion failed:', err.message);
    counts.labels = 0;
  }

  try {
    counts.who = await ingestWHOLocal();
    await logCurrentCounts('WHO');
  } catch (err) {
    console.error('[IndexBuilder] WHO ingestion failed:', err.message);
    counts.who = 0;
  }

  // Step 5: Final summary
  const totalDocs = Object.values(counts).reduce((a, b) => a + b, 0);
  const totalTime = ((Date.now() - globalStart) / 1000).toFixed(1);

  console.log('\n========================================');
  console.log('  Ingestion Complete');
  console.log('========================================');
  console.log(`  FAERS Reports:     ${counts.faers}`);
  console.log(`  CDSCO Alerts:      ${counts.cdsco}`);
  console.log(`  Drug Labels:       ${counts.labels}`);
  console.log(`  WHO VigiAccess:    ${counts.who}`);
  console.log(`  ─────────────────────────────────`);
  console.log(`  Total Documents:   ${totalDocs}`);
  console.log(`  Total Time:        ${totalTime}s`);
  console.log('========================================\n');

  // Verify final counts
  const finalCounts = await getAllCollectionCounts();
  console.log('[IndexBuilder] Final collection verification:');
  Object.entries(finalCounts).forEach(([name, count]) => {
    console.log(`  ${name}: ${count} documents`);
  });

  return { counts, totalDocs, totalTime };
}

// ─── Run if Called Directly ───────────────────────────────────────────────────
const isMain = process.argv[1] && fileURLToPath(import.meta.url).endsWith(
  process.argv[1].split('/').pop()
);

if (process.argv[1] && import.meta.url.includes(process.argv[1].replace(/^.*\//, ''))) {
  buildIndex()
    .then(() => {
      console.log('\n[IndexBuilder] Done. You can now start the backend server.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('\n[IndexBuilder] Fatal error:', err.message);
      process.exit(1);
    });
}

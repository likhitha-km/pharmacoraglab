import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { generateBatchEmbeddings } from '../rag/embeddings.js';
import { addDocuments, COLLECTIONS } from '../rag/vectorStore.js';
import { chunkCDSCOAlert } from '../rag/chunker.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─── Main Ingestor ────────────────────────────────────────────────────────────
export async function ingestCDSCO() {
  console.log('\n[CDSCO] Starting CDSCO alert ingestion...');
  const startTime = Date.now();

  // Load curated CDSCO alerts
  const alertsPath = join(__dirname, '../data/cdsco_alerts.json');
  let alerts = [];
  try {
    alerts = JSON.parse(readFileSync(alertsPath, 'utf-8'));
    console.log(`[CDSCO] Loaded ${alerts.length} CDSCO safety alerts`);
  } catch (err) {
    console.error('[CDSCO] Failed to load cdsco_alerts.json:', err.message);
    return 0;
  }

  // Chunk each alert
  const chunks = alerts.map((alert) => {
    const chunk = chunkCDSCOAlert(alert);
    return {
      id: `cdsco_${alert.id || alert.drug.replace(/\s+/g, '_')}_${alert.date}`,
      text: chunk.text,
      metadata: chunk.metadata,
    };
  });

  if (chunks.length === 0) {
    console.warn('[CDSCO] No chunks to index');
    return 0;
  }

  // Generate embeddings
  console.log(`[CDSCO] Generating embeddings for ${chunks.length} CDSCO alerts...`);
  const texts = chunks.map((c) => c.text);
  const embeddings = await generateBatchEmbeddings(texts);

  // Add to ChromaDB
  await addDocuments(
    COLLECTIONS.CDSCO_ALERTS,
    texts,
    embeddings,
    chunks.map((c) => c.metadata),
    chunks.map((c) => c.id)
  );

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`[CDSCO] Indexed ${chunks.length} CDSCO alerts in ${elapsed}s`);
  return chunks.length;
}

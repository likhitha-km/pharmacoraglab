import axios from 'axios';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { generateBatchEmbeddings } from '../rag/embeddings.js';
import { addDocuments, COLLECTIONS } from '../rag/vectorStore.js';
import { chunkFAERSReport } from '../rag/chunker.js';
import { v4 as uuidv4 } from 'uuid';

const __dirname = dirname(fileURLToPath(import.meta.url));

const FDA_API_BASE = process.env.FDA_API_BASE || 'https://api.fda.gov/drug/event.json';

const DEMO_DRUGS = [
  'Metformin', 'Amoxicillin', 'Atorvastatin', 'Paracetamol',
  'Aspirin', 'Ciprofloxacin', 'Omeprazole', 'Metoprolol',
  'Amlodipine', 'Azithromycin',
  // New Additions from user request:
  'Aceclofenac', 'Serratiopeptidase', 'Ibuprofen', 'Nimesulide',
  'Potassium Clavulanate', 'Cefixime', 'Ceftriaxone', 'Pantoprazole',
  'Domperidone', 'Ranitidine', 'Antacids', 'Cetirizine',
  'Montelukast', 'Levocetirizine', 'Fexofenadine', 'Salbutamol',
  'Telmisartan', 'Calcium', 'Vitamin D3'
];

// ─── Fetch from FDA API ───────────────────────────────────────────────────────
async function fetchFAERSForDrug(drugName, limit = 100) {
  try {
    console.log(`[FAERS] Fetching FDA API data for ${drugName}...`);
    const url = `${FDA_API_BASE}?search=patient.drug.medicinalproduct:"${encodeURIComponent(drugName)}"&limit=${limit}`;
    const response = await axios.get(url, { timeout: 15000 });
    const reports = response.data?.results || [];
    console.log(`[FAERS] Got ${reports.length} reports for ${drugName}`);
    return reports;
  } catch (err) {
    console.warn(`[FAERS] FDA API failed for ${drugName}: ${err.message}. Using sample data.`);
    return null; // Signal to use fallback
  }
}

// ─── Load Sample Data ─────────────────────────────────────────────────────────
function loadSampleData() {
  const samplePath = join(__dirname, '../data/faers_sample.json');
  try {
    return JSON.parse(readFileSync(samplePath, 'utf-8'));
  } catch {
    console.warn('[FAERS] Could not load faers_sample.json, using empty array');
    return [];
  }
}

// ─── Main Ingestor ────────────────────────────────────────────────────────────
export async function ingestFAERS() {
  console.log('\n[FAERS] Starting FAERS ingestion...');
  const startTime = Date.now();

  const allChunks = [];
  const sampleData = loadSampleData();

  for (const drug of DEMO_DRUGS) {
    // Try live FDA API first
    let reports = await fetchFAERSForDrug(drug, 100);

    // Fallback to sample data filtered by drug
    if (!reports || reports.length === 0) {
      reports = sampleData.filter(
        (r) =>
          r.patient?.drug?.some((d) =>
            (d.medicinalproduct || '').toUpperCase().includes(drug.toUpperCase())
          ) ||
          r.safetyreportid?.toLowerCase().includes(drug.slice(0, 3).toLowerCase())
      );
      console.log(`[FAERS] Using ${reports.length} sample records for ${drug}`);
    }

    // Chunk each report
    for (const report of reports) {
      const chunk = chunkFAERSReport(report);
      if (chunk) {
        allChunks.push({
          id: `faers_${report.safetyreportid || uuidv4()}_${drug.replace(/\s+/g, '_')}`,
          text: chunk.text,
          metadata: { ...chunk.metadata, drug },
        });
      }
    }

    // Small delay to respect FDA rate limits (240 req/min)
    await new Promise((r) => setTimeout(r, 300));
  }

  if (allChunks.length === 0) {
    console.warn('[FAERS] No chunks to index');
    return 0;
  }

  // Generate embeddings in batch
  console.log(`[FAERS] Generating embeddings for ${allChunks.length} FAERS chunks...`);
  const texts = allChunks.map((c) => c.text);
  const embeddings = await generateBatchEmbeddings(texts);

  // Add to ChromaDB
  await addDocuments(
    COLLECTIONS.FAERS_REPORTS,
    texts,
    embeddings,
    allChunks.map((c) => c.metadata),
    allChunks.map((c) => c.id)
  );

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`[FAERS] Indexed ${allChunks.length} FAERS chunks in ${elapsed}s`);
  return allChunks.length;
}

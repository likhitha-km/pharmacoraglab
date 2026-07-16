import axios from 'axios';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { generateBatchEmbeddings } from '../rag/embeddings.js';
import { addDocuments, COLLECTIONS } from '../rag/vectorStore.js';
import { chunkDrugLabel, chunkText } from '../rag/chunker.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const DAILYMED_BASE = process.env.DAILYMED_API_BASE || 'https://dailymed.nlm.nih.gov/dailymed/services/v2';

const DEMO_DRUGS = [
  'Metformin', 'Amoxicillin', 'Atorvastatin', 'Paracetamol',
  'Aspirin', 'Ciprofloxacin', 'Omeprazole', 'Metoprolol',
  'Amlodipine', 'Azithromycin',
];

const SECTIONS_OF_INTEREST = [
  'warnings_and_precautions',
  'adverse_reactions',
  'contraindications',
  'drug_interactions',
];

// ─── Fetch from DailyMed API ──────────────────────────────────────────────────
async function fetchDailyMedLabel(drugName) {
  try {
    const searchUrl = `${DAILYMED_BASE}/spls.json?drug_name=${encodeURIComponent(drugName)}&pagesize=1`;
    const searchResp = await axios.get(searchUrl, { timeout: 10000, headers: { 'Accept': 'application/json' } });
    const items = searchResp.data?.data || [];
    if (items.length === 0) return null;

    const setid = items[0].setid;
    const labelUrl = `${DAILYMED_BASE}/spls/${setid}.json`;
    const labelResp = await axios.get(labelUrl, { timeout: 10000, headers: { 'Accept': 'application/json' } });
    return labelResp.data?.data;
  } catch (err) {
    console.warn(`[Labels] DailyMed API failed for ${drugName}: ${err.message}`);
    return null;
  }
}

// ─── Load Local Drug Labels ───────────────────────────────────────────────────
function loadLocalLabels() {
  const labelsPath = join(__dirname, '../data/drug_labels.json');
  try {
    return JSON.parse(readFileSync(labelsPath, 'utf-8'));
  } catch {
    console.warn('[Labels] Could not load drug_labels.json');
    return [];
  }
}

// ─── Extract Section Text from DailyMed Response ─────────────────────────────
function extractSectionsFromDailyMed(labelData, drugName) {
  const sections = {};
  if (!labelData) return sections;

  // DailyMed structures vary; try common paths
  const sectionMapping = {
    'WARNINGS AND PRECAUTIONS': 'warnings_and_precautions',
    'ADVERSE REACTIONS': 'adverse_reactions',
    'CONTRAINDICATIONS': 'contraindications',
    'DRUG INTERACTIONS': 'drug_interactions',
  };

  (labelData.sections || []).forEach((section) => {
    const upperTitle = (section.title || '').toUpperCase();
    for (const [key, fieldName] of Object.entries(sectionMapping)) {
      if (upperTitle.includes(key)) {
        const text = (section.text || '')
          .replace(/<[^>]+>/g, ' ') // Strip HTML
          .replace(/\s+/g, ' ')
          .trim();
        if (text) sections[fieldName] = text;
      }
    }
  });

  return sections;
}

// ─── Main Ingestor ────────────────────────────────────────────────────────────
export async function ingestDrugLabels() {
  console.log('\n[Labels] Starting drug label ingestion...');
  const startTime = Date.now();

  const localLabels = loadLocalLabels();
  const localLabelMap = {};
  localLabels.forEach((l) => {
    localLabelMap[l.drug.toLowerCase()] = l.sections;
  });

  const allChunks = [];

  for (const drug of DEMO_DRUGS) {
    console.log(`[Labels] Processing ${drug}...`);

    // Try DailyMed API first
    let sections = null;
    const liveLabel = await fetchDailyMedLabel(drug);
    if (liveLabel) {
      sections = extractSectionsFromDailyMed(liveLabel, drug);
    }

    // Fallback to local data
    if (!sections || Object.keys(sections).length === 0) {
      sections = localLabelMap[drug.toLowerCase()] || {};
      if (Object.keys(sections).length > 0) {
        console.log(`[Labels] Using local label data for ${drug}`);
      }
    }

    // Chunk each section
    for (const sectionKey of SECTIONS_OF_INTEREST) {
      const content = sections[sectionKey];
      if (!content || content.trim().length < 20) continue;

      // Split long sections into overlapping chunks
      const textChunks = chunkText(content, 512, 64);

      for (let i = 0; i < textChunks.length; i++) {
        const chunk = chunkDrugLabel(drug, sectionKey, textChunks[i].text);
        allChunks.push({
          id: `label_${drug.toLowerCase()}_${sectionKey}_${i}`,
          text: chunk.text,
          metadata: chunk.metadata,
        });
      }
    }

    // Respectful delay
    await new Promise((r) => setTimeout(r, 500));
  }

  if (allChunks.length === 0) {
    console.warn('[Labels] No label chunks to index');
    return 0;
  }

  // Generate embeddings
  console.log(`[Labels] Generating embeddings for ${allChunks.length} label chunks...`);
  const texts = allChunks.map((c) => c.text);
  const embeddings = await generateBatchEmbeddings(texts);

  // Add to ChromaDB
  await addDocuments(
    COLLECTIONS.DRUG_LABELS,
    texts,
    embeddings,
    allChunks.map((c) => c.metadata),
    allChunks.map((c) => c.id)
  );

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`[Labels] Indexed ${allChunks.length} drug label chunks in ${elapsed}s`);
  return allChunks.length;
}

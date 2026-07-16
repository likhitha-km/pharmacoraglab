import express from 'express';
import { orchestrate } from '../agents/orchestratorAgent.js';
import { callGroq } from '../services/groqService.js';

const router = express.Router();

// In-memory cache for drug profiles (demo performance)
const profileCache = new Map();

// Suggested queries for autocomplete
const SUGGESTED_QUERIES = [
  'Show reported liver toxicity of Metformin',
  'Fatal outcomes reported for Paracetamol overdose',
  'CDSCO safety alerts for fixed dose combinations',
  'Ciprofloxacin tendon rupture adverse events',
  'Amoxicillin anaphylaxis and allergy reactions',
  'Atorvastatin muscle toxicity and rhabdomyolysis',
  'Azithromycin cardiac QT prolongation risk',
  'Aspirin gastrointestinal bleeding in elderly patients',
  'Metoprolol bradycardia and heart block reports',
  'Omeprazole long-term adverse effects hypomagnesemia',
  'Amlodipine peripheral edema reports India',
  'Drug reactions in pediatric patients India',
  'Serious adverse events during pregnancy',
  'Compare Amoxicillin vs Ciprofloxacin adverse event profiles',
  'CDSCO drug bans and recalls 2020-2023',
];

// ─── POST /api/query — Main query endpoint ────────────────────────────────────
router.post('/', async (req, res) => {
  const { query, options = {} } = req.body;

  // Validation
  if (!query || typeof query !== 'string') {
    return res.status(400).json({ error: 'Query string is required' });
  }
  const trimmed = query.trim();
  if (trimmed.length < 3) {
    return res.status(400).json({ error: 'Query must be at least 3 characters' });
  }
  if (trimmed.length > 500) {
    return res.status(400).json({ error: 'Query must not exceed 500 characters' });
  }

  const startTime = Date.now();
  console.log(`[Query] "${trimmed}"`);

  try {
    const result = await orchestrate(trimmed, options);
    const processingTime = Date.now() - startTime;

    console.log(
      `[Query] Completed in ${processingTime}ms | ` +
      `Reports: ${result.answer?.total_reports_found || 0} | ` +
      `Critical: ${result.isSafetyCritical}`
    );

    res.json({ ...result, processingTime });
  } catch (err) {
    console.error('[Query] Orchestration error:', err.message);
    res.status(500).json({
      error: 'Query processing failed',
      message: err.message,
      query: trimmed,
    });
  }
});

// ─── GET /api/query/suggest — Autocomplete suggestions ────────────────────────
router.get('/suggest', (req, res) => {
  const q = (req.query.q || '').toLowerCase().trim();

  if (!q || q.length < 1) {
    return res.json({ suggestions: SUGGESTED_QUERIES.slice(0, 5) });
  }

  const matches = SUGGESTED_QUERIES
    .filter((s) => s.toLowerCase().includes(q))
    .slice(0, 5);

  res.json({ suggestions: matches });
});

// ─── GET /api/drug/:drugName/profile — Drug safety profile ───────────────────
router.get('/:drugName/profile', async (req, res) => {
  const { drugName } = req.params;
  const normalizedName = drugName.trim();

  if (!normalizedName) {
    return res.status(400).json({ error: 'Drug name is required' });
  }

  // Check cache
  const cacheKey = normalizedName.toLowerCase();
  if (profileCache.has(cacheKey)) {
    console.log(`[Query] Cache hit for drug profile: ${normalizedName}`);
    return res.json({ ...profileCache.get(cacheKey), _cached: true });
  }

  console.log(`[Query] Generating drug profile for: ${normalizedName}`);

  try {
    const result = await orchestrate(`Complete pharmacovigilance safety profile of ${normalizedName}: adverse reactions, severity distribution, MedDRA terms, CDSCO alerts, WHO reports, and recommended monitoring actions`);

    // Cache for demo session
    profileCache.set(cacheKey, result);

    res.json(result);
  } catch (err) {
    console.error('[Query] Drug profile error:', err.message);
    res.status(500).json({ error: 'Failed to generate drug profile', message: err.message });
  }
});

// ─── POST /api/query/compare — Drug comparison ────────────────────────────────
router.post('/compare', async (req, res) => {
  const { drugs } = req.body;

  if (!Array.isArray(drugs) || drugs.length < 2 || drugs.length > 3) {
    return res.status(400).json({ error: 'Provide 2-3 drug names for comparison' });
  }

  console.log(`[Query] Comparing drugs: ${drugs.join(', ')}`);

  try {
    // Run queries in parallel for each drug (optimized: skip citation and triage)
    const results = await Promise.allSettled(
      drugs.map((drug) =>
        orchestrate(`Adverse event profile and safety summary for ${drug}`, { skipCitation: true, skipTriage: true })
      )
    );

    const comparison = drugs.map((drug, i) => ({
      drug,
      profile: results[i].status === 'fulfilled' ? results[i].value : null,
      error: results[i].status === 'rejected' ? results[i].reason?.message : null,
    }));

    res.json({ comparison, drugsCompared: drugs });
  } catch (err) {
    console.error('[Query] Comparison error:', err.message);
    res.status(500).json({ error: 'Drug comparison failed', message: err.message });
  }
});

// ─── POST /api/query/translate ──────────────────────────────────────────────
router.post('/translate', async (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Text required' });
  try {
    const translation = await callGroq(
      "You are a medical translator. Translate the following text to professional Hindi. Ensure medical terms are accurately translated or transliterated if a direct translation doesn't exist. Return ONLY the translated Hindi text without any conversational filler.",
      text
    );
    res.json({ translation });
  } catch (err) {
    console.error('[Query] Translate error:', err.message);
    res.status(500).json({ error: 'Translation failed' });
  }
});

// ─── POST /api/query/chat ───────────────────────────────────────────────────
router.post('/chat', async (req, res) => {
  const { question, context } = req.body;
  if (!question) return res.status(400).json({ error: 'Question required' });
  try {
    const prompt = `You are PharmacoRAG's follow-up AI assistant. Answer the user's question based strictly on this context:\n\n${context}\n\nKeep your answer concise (under 3 sentences) and strictly related to the drug data provided.`;
    const answer = await callGroq(prompt, question);
    res.json({ answer });
  } catch (err) {
    console.error('[Query] Chat error:', err.message);
    res.status(500).json({ error: 'Chat failed' });
  }
});

export default router;

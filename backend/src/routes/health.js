import express from 'express';
import { checkConnection } from '../services/chromaService.js';
import { getAllCollectionCounts } from '../rag/vectorStore.js';

const router = express.Router();

// GET /api/health
router.get('/', async (req, res) => {
  const chromaConnected = await checkConnection();
  const groqConfigured =
    process.env.GROQ_API_KEY &&
    process.env.GROQ_API_KEY !== 'your_groq_api_key_here';

  let collectionCounts = {};
  if (chromaConnected) {
    try {
      collectionCounts = await getAllCollectionCounts();
    } catch {
      collectionCounts = {};
    }
  }

  const totalDocs = Object.values(collectionCounts).reduce((a, b) => a + b, 0);

  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    chroma: chromaConnected ? 'connected' : 'disconnected',
    groq: groqConfigured ? 'configured' : 'missing_api_key',
    collections: collectionCounts,
    totalDocuments: totalDocs,
    models: {
      fast: process.env.GROQ_MODEL_FAST,
      smart: process.env.GROQ_MODEL_SMART,
    },
  });
});

export default router;

import express from 'express';
import { buildIndex } from '../ingestion/indexBuilder.js';
import { getAllCollectionCounts } from '../rag/vectorStore.js';
import { checkConnection } from '../services/chromaService.js';

const router = express.Router();

// Track ingestion status
let ingestionStatus = { running: false, lastRun: null, lastResult: null };

// POST /api/ingest/trigger — Rebuild the full index
router.post('/trigger', async (req, res) => {
  if (ingestionStatus.running) {
    return res.status(409).json({
      error: 'Ingestion already in progress',
      startedAt: ingestionStatus.startedAt,
    });
  }

  ingestionStatus.running = true;
  ingestionStatus.startedAt = new Date().toISOString();

  res.json({
    status: 'started',
    message: 'Index rebuild started. This takes 3-10 minutes. Check /api/ingest/status for progress.',
    startedAt: ingestionStatus.startedAt,
  });

  // Run ingestion asynchronously (don't block the response)
  buildIndex()
    .then((result) => {
      ingestionStatus = {
        running: false,
        lastRun: new Date().toISOString(),
        lastResult: result,
        status: 'success',
      };
      console.log('[Ingest] Index rebuild completed');
    })
    .catch((err) => {
      ingestionStatus = {
        running: false,
        lastRun: new Date().toISOString(),
        lastResult: null,
        status: 'failed',
        error: err.message,
      };
      console.error('[Ingest] Index rebuild failed:', err.message);
    });
});

// GET /api/ingest/status — Current index status
router.get('/status', async (req, res) => {
  const connected = await checkConnection();
  let collections = {};

  if (connected) {
    try {
      collections = await getAllCollectionCounts();
    } catch {
      collections = {};
    }
  }

  const collectionList = Object.entries(collections).map(([name, count]) => ({
    name,
    count,
    lastUpdated: ingestionStatus.lastRun || 'Never',
  }));

  res.json({
    chromaConnected: connected,
    ingestionRunning: ingestionStatus.running,
    lastRun: ingestionStatus.lastRun,
    lastStatus: ingestionStatus.status || 'never_run',
    collections: collectionList,
    totalDocuments: Object.values(collections).reduce((a, b) => a + b, 0),
    lastResult: ingestionStatus.lastResult,
  });
});

export default router;

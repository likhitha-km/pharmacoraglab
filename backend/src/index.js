import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { checkConnection } from './services/chromaService.js';
import { initCollections } from './rag/vectorStore.js';
import { warmUpEmbeddings } from './rag/embeddings.js';

// Routes
import healthRouter from './routes/health.js';
import queryRouter from './routes/query.js';
import ingestRouter from './routes/ingest.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors({
  origin: [
    process.env.FRONTEND_URL || 'http://localhost:5173',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
  ],
  credentials: true,
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/health', healthRouter);
app.use('/api/query', queryRouter);
app.use('/api/drug', queryRouter);   // Drug profile route is on query router
app.use('/api/ingest', ingestRouter);

// Root
app.get('/', (req, res) => {
  res.json({
    name: 'PharmacoRAG API',
    version: '1.0.0',
    description: 'Pharmacovigilance Intelligence Assistant — Multi-Agent RAG System',
    endpoints: {
      health: 'GET /api/health',
      query: 'POST /api/query',
      suggest: 'GET /api/query/suggest?q=',
      drugProfile: 'GET /api/drug/:name/profile',
      compare: 'POST /api/query/compare',
      ingestStatus: 'GET /api/ingest/status',
      ingestTrigger: 'POST /api/ingest/trigger',
    },
  });
});

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Not found', path: req.path });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('[Server] Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

// ─── Startup ──────────────────────────────────────────────────────────────────
async function startServer() {
  console.log('\n========================================');
  console.log('  PharmacoRAG Backend — Starting Up');
  console.log('========================================');

  // Check ChromaDB
  console.log('[Startup] Checking ChromaDB connection...');
  const chromaConnected = await checkConnection();
  if (!chromaConnected) {
    console.warn('[Startup] WARNING: ChromaDB not connected. Start with: docker-compose up -d');
    console.warn('[Startup] Server will start, but queries require ChromaDB running.');
  } else {
    console.log('[Startup] ChromaDB connected');

    // Initialize collections (create if not exist)
    try {
      await initCollections();
    } catch (err) {
      console.warn('[Startup] Collection init warning:', err.message);
    }
  }

  // Check Groq API key
  if (!process.env.GROQ_API_KEY || process.env.GROQ_API_KEY === 'your_groq_api_key_here') {
    console.warn('[Startup] WARNING: GROQ_API_KEY not configured. Set it in backend/.env');
  } else {
    console.log('[Startup] Groq API key configured');
  }

  // Warm up embedding model in background
  console.log('[Startup] Pre-warming embedding model (background)...');
  warmUpEmbeddings().catch(() => {}); // Non-fatal

  // Start server
  app.listen(PORT, () => {
    console.log(`\n[Startup] Server running on http://localhost:${PORT}`);
    console.log(`[Startup] Health: http://localhost:${PORT}/api/health`);
    console.log('[Startup] Ready to process pharmacovigilance queries\n');
  });
}

startServer();

export default app;

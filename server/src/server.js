import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config, warnInsecureDefaults } from './config.js';
import { migrate } from './db/migrate.js';
import { seedDemo } from './db/seed.js';
import { createDemoExamples } from './demo/examples.js';
import { DEMO_MODE } from './auth/demo.js';
import { closeDb } from './db/index.js';
import { loadContext, csrfGuard } from './auth/session.js';
import { AppError } from './lib/util.js';
import authRoutes from './routes/auth.js';
import orgRoutes from './routes/org.js';
import investigationRoutes from './routes/investigations.js';
import dataRoutes from './routes/data.js';
import workspaceRoutes, { platform } from './routes/workspace.js';
import assistantRoutes from './routes/assistant.js';
import agentAccessRoutes from './routes/agentAccess.js';
import reportRoutes from './routes/reports.js';
import { mcpRouter } from './mcp/server.js';
import { a2aRouter, wellKnown } from './a2a/index.js';
import { recoverInterruptedRuns } from './pipeline/orchestrator.js';
import { warmEmbeddings } from './services/embeddings.js';
import { refreshModels } from './services/llm.js';
import { startScheduler, seedPublicLibrary, runRetention } from './jobs/scheduler.js';

export function buildApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: config.isProduction ? {
    directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:'], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com'], connectSrc: ["'self'"] },
  } : false }));
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  // Agent interfaces: MCP (tools for any AI agent), A2A, and discovery files. They use
  // bearer agent tokens, never the session cookie, so the CSRF guard does not apply.
  app.use('/.well-known', (_req, res, next) => { res.setHeader('Access-Control-Allow-Origin', '*'); next(); }, wellKnown);
  app.use('/mcp', mcpRouter);
  app.use('/a2a', a2aRouter);
  app.use('/api', rateLimit({ windowMs: 60e3, limit: 600, standardHeaders: true, legacyHeaders: false }));
  app.use('/api', loadContext, csrfGuard);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes);
  app.use('/api/org', orgRoutes);
  app.use('/api/investigations', investigationRoutes);
  app.use('/api/data', dataRoutes);
  app.use('/api/platform', platform);
  app.use('/api/assistant', assistantRoutes);
  app.use('/api/agent-access', agentAccessRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api', workspaceRoutes);
  app.use('/api', (_req, _res, next) => next(new AppError(404, 'Not found.', 'not_found')));

  // Serve the built web app when present (single-service deployment).
  const dist = path.resolve(config.root, '../web/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api|mcp|a2a|\.well-known).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // Errors: readable message for people, details only in the server log.
  app.use((err, req, res, _next) => {
    if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'That file is too large.' });
    if (err instanceof AppError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err?.status === 400 && err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request could not be read.' });
    console.error(`[error] ${req.method} ${req.path}`, err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again; if it keeps happening, contact your administrator.' });
  });
  return app;
}

async function main() {
  warnInsecureDefaults();
  await migrate();
  if (DEMO_MODE) {
    // Hosted demo: create the demo workspace in this process, and keep its shared accounts usable.
    await seedDemo({ restore: true });
    console.log('[demo] Demo workspace ready; demo accounts are restored every 30 minutes.');
    setInterval(() => seedDemo({ restore: true }).catch((e) => console.warn('[demo] restore', e.message)), 30 * 60e3).unref();
  }
  await recoverInterruptedRuns();
  const app = buildApp();
  const server = app.listen(config.port, () => {
    console.log(`PharmacoRAG is running at http://localhost:${config.port}`);
    // Hosted demo: make sure the review queue and watchlist have examples (creating and running
    // new investigations on live sources if the workspace is empty). Runs once, in the background.
    if (DEMO_MODE && process.env.DEMO_EXAMPLES !== 'off') {
      createDemoExamples({ base: `http://127.0.0.1:${config.port}`, allowNew: true, log: (m) => console.log(`[demo] ${m}`) })
        .catch((e) => console.warn('[demo] examples', e.message));
    }
  });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use — is PharmacoRAG already running?` : e.message);
    closeDb().finally(() => process.exit(1));
  });
  // Close the database cleanly on shutdown so stored data is never left half-written.
  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`Shutting down (${signal})…`);
    server.close();
    closeDb().catch(() => {}).finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  // Background preparation: search model, public library, AI catalogue.
  warmEmbeddings().then(() => seedPublicLibrary()).catch((e) => console.warn('[startup] library', e.message));
  refreshModels(true).catch(() => {});
  runRetention().catch(() => {});
  startScheduler();
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}

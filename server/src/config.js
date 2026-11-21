import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dataDir = path.resolve(root, process.env.DATA_DIR || './data');
fs.mkdirSync(dataDir, { recursive: true });

/**
 * Secrets: in production they must come from the environment.
 * For local use we generate them once and keep them in the data folder so
 * sessions and encrypted fields survive restarts.
 */
function loadLocalSecrets() {
  const file = path.join(dataDir, 'local-secrets.json');
  let secrets = {};
  if (fs.existsSync(file)) {
    try { secrets = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { secrets = {}; }
  }
  let changed = false;
  for (const key of ['sessionSecret', 'encryptionKey', 'pseudonymKey']) {
    if (!secrets[key]) { secrets[key] = crypto.randomBytes(32).toString('base64'); changed = true; }
  }
  if (changed) fs.writeFileSync(file, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  return secrets;
}

const isProduction = process.env.NODE_ENV === 'production';
const local = loadLocalSecrets();

function list(v, fallback) {
  const s = (v || '').trim();
  return (s ? s : fallback).split(',').map((x) => x.trim()).filter(Boolean);
}

export const config = {
  root,
  dataDir,
  isProduction,
  port: Number(process.env.PORT || 4000),
  appUrl: process.env.APP_URL || 'http://localhost:5173',
  corsOrigins: list(process.env.CORS_ORIGINS, 'http://localhost:5173,http://127.0.0.1:5173'),
  databaseUrl: process.env.DATABASE_URL || '',
  sessionSecret: process.env.SESSION_SECRET || local.sessionSecret,
  encryptionKey: Buffer.from(process.env.DATA_ENCRYPTION_KEY || local.encryptionKey, 'base64'),
  pseudonymKey: Buffer.from(process.env.PSEUDONYM_KEY || local.pseudonymKey, 'base64'),
  sessionHours: Number(process.env.SESSION_HOURS || 12),
  allowSignup: (process.env.ALLOW_SIGNUP || 'true') !== 'false',
  platformAdminEmails: list(process.env.PLATFORM_ADMIN_EMAILS, ''),
  nebius: {
    apiKey: process.env.NEBIUS_API_KEY || '',
    baseUrl: process.env.NEBIUS_BASE_URL || 'https://api.tokenfactory.nebius.com/v1/',
    fastModels: list(process.env.NEBIUS_MODELS_FAST, 'Qwen/Qwen3-30B-A3B-Instruct-2507,openai/gpt-oss-120b,meta-llama/Meta-Llama-3.1-8B-Instruct'),
    strongModels: list(process.env.NEBIUS_MODELS_STRONG, 'Qwen/Qwen3-235B-A22B-Instruct-2507,deepseek-ai/DeepSeek-V4.1-Flash-1017,openai/gpt-oss-120b,meta-llama/Llama-3.3-70B-Instruct'),
    timeoutMs: Number(process.env.NEBIUS_TIMEOUT_MS || 90000),
    // Published per-million-token prices used only for the admin usage estimate.
    pricePerMillion: {
      'meta-llama/Meta-Llama-3.1-8B-Instruct': [0.02, 0.06],
      'meta-llama/Llama-3.3-70B-Instruct': [0.13, 0.40],
      'Qwen/Qwen3-30B-A3B-Instruct-2507': [0.10, 0.30],
      'Qwen/Qwen3-235B-A22B-Instruct-2507': [0.20, 0.60],
      'openai/gpt-oss-120b': [0.15, 0.60],
    },
  },
  openfda: {
    base: process.env.OPENFDA_BASE || 'https://api.fda.gov',
    apiKey: process.env.OPENFDA_API_KEY || '',
  },
  europePmcBase: process.env.EUROPEPMC_BASE || 'https://www.ebi.ac.uk/europepmc/webservices/rest',
  rxnavBase: process.env.RXNAV_BASE || 'https://rxnav.nlm.nih.gov/REST',
  embeddings: {
    enabled: (process.env.LOCAL_SEARCH_MODEL || 'on') !== 'off',
    model: process.env.LOCAL_SEARCH_MODEL_NAME || 'Xenova/bge-small-en-v1.5',
    dims: 384,
    cacheDir: path.join(dataDir, 'models'),
  },
  cacheHours: Number(process.env.SOURCE_CACHE_HOURS || 24),
  watchCron: process.env.WATCH_CRON || '15 2 * * *',
  smtp: process.env.SMTP_URL || '',
};

export function warnInsecureDefaults(log = console) {
  if (config.isProduction) {
    for (const k of ['SESSION_SECRET', 'DATA_ENCRYPTION_KEY', 'PSEUDONYM_KEY']) {
      if (!process.env[k]) log.warn(`[config] ${k} is not set; using locally generated value. Set it explicitly in production.`);
    }
  }
}

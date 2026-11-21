import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

/**
 * Database adapter.
 * - With DATABASE_URL set, connects to a PostgreSQL server (pgvector required).
 * - Otherwise runs an embedded PostgreSQL (PGlite) stored in the data folder,
 *   so the product works on a laptop with nothing else installed.
 * Both expose: query(sql, params) -> { rows }, tx(fn).
 */
let impl = null;

async function createPg() {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
  return {
    kind: 'postgres',
    async query(sql, params = []) { return pool.query(sql, params); },
    async exec(sql) { return pool.query(sql); },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const res = await fn({ query: (s, p = []) => client.query(s, p) });
        await client.query('COMMIT');
        return res;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    async close() { await pool.end(); },
  };
}

function acquireLock(dir) {
  const lock = `${dir}.lock`;
  if (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, 'utf8'));
    let alive = false;
    try { if (pid) { process.kill(pid, 0); alive = true; } } catch { alive = false; }
    if (alive && pid !== process.pid) {
      throw new Error(`The built-in database is already open in another PharmacoRAG process (pid ${pid}). Stop it first, or set DATABASE_URL to use a PostgreSQL server.`);
    }
  }
  fs.writeFileSync(lock, String(process.pid));
  return () => { try { if (Number(fs.readFileSync(lock, 'utf8')) === process.pid) fs.unlinkSync(lock); } catch { /* already gone */ } };
}

async function createPglite(dir) {
  const release = dir ? acquireLock(dir) : () => {};
  process.once('exit', release);
  const { PGlite } = await import('@electric-sql/pglite');
  const { vector } = await import('@electric-sql/pglite-pgvector');
  const db = await PGlite.create(dir, { extensions: { vector } });
  // PGlite is single-connection; serialise transactions so they never interleave.
  let chain = Promise.resolve();
  const serial = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };
  // Note: inside tx(fn), only use the handle passed to fn — never the global q().
  return {
    kind: 'embedded',
    async query(sql, params = []) { return serial(() => db.query(sql, params)); },
    async exec(sql) { return serial(() => db.exec(sql)); },
    async tx(fn) {
      return serial(async () => db.transaction(async (t) => fn({ query: (s, p = []) => t.query(s, p) })));
    },
    async close() { await db.close(); release(); },
  };
}

export async function initDb({ memory = false } = {}) {
  if (impl) return impl;
  if (config.databaseUrl) impl = await createPg();
  else impl = await createPglite(memory ? undefined : path.join(config.dataDir, 'db'));
  return impl;
}

export function db() {
  if (!impl) throw new Error('Database not initialised');
  return impl;
}

export const q = (sql, params) => db().query(sql, params);
export const one = async (sql, params) => (await db().query(sql, params)).rows[0] || null;
export const many = async (sql, params) => (await db().query(sql, params)).rows;
export const tx = (fn) => db().tx(fn);

export async function closeDb() {
  if (impl) { await impl.close(); impl = null; }
}

export function toVector(arr) {
  return `[${arr.map((x) => Number(x).toFixed(6)).join(',')}]`;
}

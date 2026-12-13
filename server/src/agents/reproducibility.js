import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { config } from '../config.js';
import { sleep } from '../lib/util.js';
import { actionLog } from './team.js';

/**
 * Reproducibility auditor. Re-calculates every reporting ratio with a second, independent
 * implementation (Python, standard library only) inside an isolated, short-lived sandbox
 * (Sandcovery), then compares the results with the statistician's figures.
 *
 * - The script only receives the four counts of each 2×2 table, as JSON; it has no network
 *   need and no access to anything else in PharmacoRAG.
 * - Without a Sandcovery key it can use the server's own python3 (labelled "not isolated"),
 *   or it reports that the check was not run. It never changes a figure: a mismatch is
 *   shown to the reviewer as a data-quality warning.
 */
export const TOLERANCE = 0.011; // figures are shown to 2 decimals

export const PY_CHECK = String.raw`
import json, math, sys
Z = 1.959963984540054
def r2(x): return None if x is None or not math.isfinite(x) else round(x + 0.0, 2)
def ratios(a, b, c, d):
    if min(a, b, c, d) < 0 or a < 3 or 0 in (b, c, d): return None
    ror = (a / b) / (c / d); se_ror = math.sqrt(1/a + 1/b + 1/c + 1/d)
    prr = (a / (a + b)) / (c / (c + d)); se_prr = math.sqrt(1/a - 1/(a + b) + 1/c - 1/(c + d))
    n = a + b + c + d
    chi2 = n * (abs(a*d - b*c) - n/2) ** 2 / ((a + b) * (c + d) * (a + c) * (b + d))
    return {"ror": r2(ror), "rorLow": r2(math.exp(math.log(ror) - Z*se_ror)), "rorHigh": r2(math.exp(math.log(ror) + Z*se_ror)),
            "prr": r2(prr), "prrLow": r2(math.exp(math.log(prr) - Z*se_prr)), "prrHigh": r2(math.exp(math.log(prr) + Z*se_prr)),
            "chi2": None if chi2 is None else round(chi2, 1)}
tables = json.loads(sys.stdin.read() if len(sys.argv) < 2 else sys.argv[1])
out = {"python": sys.version.split()[0], "results": {}}
for t in tables:
    out["results"][t["id"]] = ratios(t["a"], t["b"], t["c"], t["d"])
print(json.dumps(out))
`;

/** The 2×2 tables behind the statistician's ratio figures. */
export function tablesFrom(metrics) {
  return (metrics || [])
    .filter((m) => (m.key === 'ror' || m.key === 'prr' || m.key.startsWith('cmp_')) && !m.suppressed && m.inputs && ['a', 'b', 'c', 'd'].every((k) => Number.isFinite(m.inputs[k])))
    .map((m) => ({ id: m.id, key: m.key, label: m.label, a: m.inputs.a, b: m.inputs.b, c: m.inputs.c, d: m.inputs.d, shown: m.display }));
}

const NUM = /-?\d+(?:\.\d+)?/g;

/** Compare the independent results with the figures as displayed. */
export function compare(tables, results) {
  const rows = [];
  for (const t of tables) {
    const r = results?.[t.id];
    if (!r) { rows.push({ id: t.id, label: t.label, match: false, note: 'Not calculable in the independent check.' }); continue; }
    const shown = String(t.shown).replace(/95% range/g, '').match(NUM)?.map(Number) || [];
    const expected = t.key === 'prr' ? [r.prr, r.prrLow, r.prrHigh, r.chi2] : [r.ror, r.rorLow, r.rorHigh];
    const ok = expected.every((v, i) => v != null && shown[i] != null && Math.abs(v - shown[i]) <= (i === 3 ? 0.11 : TOLERANCE));
    rows.push({ id: t.id, label: t.label, match: ok, shown: t.shown, independent: t.key === 'prr' ? `${r.prr} (95% range ${r.prrLow}–${r.prrHigh}); chi-squared ${r.chi2}` : `${r.ror} (95% range ${r.rorLow}–${r.rorHigh})` });
  }
  return rows;
}

// ── Sandcovery (https://www.sandcovery.com/docs) ──────────────────────────────
async function sc(method, path, body, { timeoutMs = 30000, headers = {} } = {}) {
  const res = await fetch(`${config.sandcovery.base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${config.sandcovery.apiKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = data?.error?.code || data?.error?.reason || data?.reason || data?.error?.message || res.statusText;
    throw new Error(`Sandcovery ${method} ${path.split('/').slice(0, 3).join('/')} → ${res.status} ${reason}`);
  }
  return data;
}

async function runInSandcovery(input, log) {
  const body = { slug: config.sandcovery.slug, ttl_seconds: 300, idle_timeout_seconds: 120 };
  if (config.sandcovery.image) body.image = config.sandcovery.image;
  log('Starting an isolated sandbox', `${config.sandcovery.slug}${config.sandcovery.image ? `, image ${config.sandcovery.image}` : ''}`);
  let box = await sc('POST', '/sandboxes', body, { headers: { 'Idempotency-Key': crypto.randomUUID() }, timeoutMs: 90000 });
  const id = box.id;
  try {
    for (let i = 0; i < 40 && box.status === 'creating'; i++) { await sleep(1500); box = await sc('GET', `/sandboxes/${id}`); }
    if (box.status !== 'running') throw new Error(`sandbox ${box.status}${box.end_reason ? ` (${box.end_reason})` : ''}`);
    log('Sandbox ready', `${box.provider || 'provider'} · ${box.region || 'region not stated'}`);
    const script = Buffer.from(PY_CHECK).toString('base64');
    const data = Buffer.from(JSON.stringify(input)).toString('base64');
    const command = `echo ${script} | base64 -d > /tmp/prag_check.py && echo ${data} | base64 -d | (python3 /tmp/prag_check.py || python /tmp/prag_check.py)`;
    const r = await sc('POST', `/sandboxes/${id}/exec`, { command, timeout_seconds: 60 }, { timeoutMs: 90000 });
    if (r.exit_code !== 0) throw new Error(`check exited with code ${r.exit_code}: ${String(r.stderr || '').slice(0, 200)}`);
    return { output: JSON.parse(r.stdout), where: `Sandcovery sandbox ${id} (${box.provider || 'routed provider'})`, isolated: true, durationMs: r.duration_ms };
  } finally {
    sc('DELETE', `/sandboxes/${id}`).catch(() => {});
  }
}

function runLocally(input) {
  return new Promise((resolve, reject) => {
    const child = execFile('python3', ['-I', '-c', PY_CHECK], { timeout: 20000, maxBuffer: 1 << 20 }, (err, stdout) => {
      if (err) return reject(new Error(err.code === 'ENOENT' ? 'python3 is not installed on this server' : err.message));
      try { resolve({ output: JSON.parse(stdout), where: 'Python on the PharmacoRAG server (not isolated)', isolated: false }); } catch (e) { reject(e); }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

export function reproducibilityMode() {
  if (config.sandcovery.apiKey) return 'sandcovery';
  if (config.sandcovery.localPython) return 'local';
  return 'off';
}

/**
 * @returns {Promise<{status:'verified'|'mismatch'|'not_run'|'nothing_to_check', where?:string, isolated?:boolean, rows:any[], message:string, actions:any[]}>}
 */
export async function reproduceFigures(metrics, { onAction } = {}) {
  const { actions, log: logRaw } = actionLog(onAction);
  const log = (action, detail) => logRaw(action, detail);
  const tables = tablesFrom(metrics);
  if (!tables.length) {
    log('Nothing to re-calculate', 'No reporting ratios were calculated in this run');
    return { status: 'nothing_to_check', rows: [], message: 'No reporting ratios to re-calculate.', actions };
  }
  const mode = reproducibilityMode();
  if (mode === 'off') {
    log('Independent check not set up', 'Add a Sandcovery key to re-calculate figures in an isolated sandbox');
    return { status: 'not_run', rows: [], message: 'Independent re-calculation is not set up on this server.', actions };
  }
  const input = tables.map(({ id, a, b, c, d }) => ({ id, a, b, c, d }));
  log('Re-calculating with a second implementation', `${tables.length} ${tables.length === 1 ? 'table' : 'tables'} · Python, standard library only`);
  let run;
  try {
    run = mode === 'sandcovery' ? await runInSandcovery(input, log) : await runLocally(input);
  } catch (e) {
    if (mode === 'sandcovery' && config.sandcovery.localPython) {
      log('Sandbox unavailable, using local Python', String(e.message).slice(0, 160));
      try { run = await runLocally(input); } catch (e2) { e = e2; }
    }
    if (!run) {
      log('Independent check could not run', String(e.message).slice(0, 160));
      return { status: 'not_run', rows: [], message: `The independent check could not run: ${String(e.message).slice(0, 160)}`, actions };
    }
  }
  const rows = compare(tables, run.output.results);
  const bad = rows.filter((r) => !r.match);
  log(bad.length ? 'Differences found' : 'All figures reproduced', `${rows.length - bad.length} of ${rows.length} match · ${run.where}`);
  return {
    status: bad.length ? 'mismatch' : 'verified', where: run.where, isolated: run.isolated, python: run.output.python, rows, actions,
    message: bad.length ? `${bad.length} of ${rows.length} reporting ratios did not reproduce in the independent check; review before relying on them.`
      : `All ${rows.length} reporting ${rows.length === 1 ? 'ratio' : 'ratios'} reproduced exactly by an independent implementation (${run.isolated ? 'isolated sandbox' : 'server Python'}).`,
  };
}

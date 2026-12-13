import crypto from 'node:crypto';
import { config } from '../config.js';

// ─── Errors ─────────────────────────────────────────────────────────────────
export class AppError extends Error {
  constructor(status, message, code = 'error', details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const badRequest = (m, d) => new AppError(400, m, 'invalid_request', d);
export const unauthorized = (m = 'Please sign in to continue.') => new AppError(401, m, 'unauthorized');
export const forbidden = (m = 'You do not have access to this.') => new AppError(403, m, 'forbidden');
export const notFound = (m = 'Not found.') => new AppError(404, m, 'not_found');
export const conflict = (m) => new AppError(409, m, 'conflict');

/** Validate a request body with a zod schema; throws a readable 400. */
export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const issue = r.error.issues[0];
    const field = issue?.path?.join('.') || 'input';
    throw badRequest(`Please check "${field}": ${issue?.message || 'invalid value'}.`);
  }
  return r.data;
}

// ─── Hashing / crypto ───────────────────────────────────────────────────────
/** SHA-256 of a file's exact bytes: matches `shasum -a 256 <file>`. */
export const fileSha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
export const sha256 = (s) => crypto.createHash('sha256').update(typeof s === 'string' ? s : JSON.stringify(s)).digest('hex');

export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
}
export const hashObject = (v) => sha256(stableStringify(v));

export function encrypt(plain) {
  if (plain == null || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', config.encryptionKey, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decrypt(token) {
  if (!token) return null;
  const [v, iv, tag, data] = String(token).split(':');
  if (v !== 'v1') return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', config.encryptionKey, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

/** Keyed pseudonym for identifiers (case numbers etc.) — same input, same output, not reversible. */
export const pseudonym = (value, orgId) =>
  crypto.createHmac('sha256', config.pseudonymKey).update(`${orgId}:${String(value).trim().toLowerCase()}`).digest('hex').slice(0, 20);

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

// ─── Personal-information masking (deterministic) ───────────────────────────
const PII_RULES = [
  ['email', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi],
  ['id number', /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g], // Aadhaar-like
  ['id number', /\b[A-Z]{5}\d{4}[A-Z]\b/g], // PAN
  ['phone', /(?:\+?91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b/g],
  ['phone', /\+?\d{1,3}[ -]?\(?\d{2,4}\)?[ -]?\d{3,4}[ -]?\d{3,4}\b/g],
  ['record number', /\b(?:MRN|UHID|IP\s?No|OP\s?No|Reg(?:istration)?\s?No)\.?\s*[:#-]?\s*[A-Z0-9-]{3,}\b/gi],
  ['date of birth', /\b(?:DOB|D\.O\.B\.?|date of birth)\s*[:-]?\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/gi],
  ['name', /\b(?:Mr|Mrs|Ms|Miss|Shri|Smt|Kumari|Master|Baby)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}/g],
  ['name', /\b(?:patient(?:'s)? name|name of (?:the )?patient)\s*[:-]\s*[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,3}/gi],
];

export function maskPersonalInfo(text) {
  if (!text) return { text: text || '', found: [] };
  let out = String(text);
  const found = new Set();
  for (const [label, re] of PII_RULES) {
    out = out.replace(re, () => { found.add(label); return `[${label} hidden]`; });
  }
  return { text: out, found: [...found] };
}

// ─── Text helpers ───────────────────────────────────────────────────────────
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const MINOR_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'with', 'without']);
/** Title case for reaction and medicine names, keeping short joining words lower case ("Drug Reaction with Eosinophilia and Systemic Symptoms"). */
export const titleCase = (s) => String(s || '').toLowerCase().replace(/[a-z][a-z']*/g, (w, i) => (i > 0 && MINOR_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1)));
export const uniq = (arr) => [...new Set(arr.filter(Boolean))];
export function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'org';
}
export const fmtInt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Split text into overlapping passages on sentence boundaries, keeping character offsets. */
export function chunkText(text, { size = 900, overlap = 150 } = {}) {
  const src = String(text || '').replace(/\s+/g, ' ').trim();
  if (!src) return [];
  if (src.length <= size) return [{ text: src, start: 0, end: src.length }];
  const out = [];
  let start = 0;
  while (start < src.length) {
    let end = Math.min(src.length, start + size);
    if (end < src.length) {
      const window = src.slice(start, end);
      const cut = Math.max(window.lastIndexOf('. '), window.lastIndexOf('; '));
      if (cut > size * 0.5) end = start + cut + 1;
    }
    out.push({ text: src.slice(start, end).trim(), start, end });
    if (end >= src.length) break;
    start = Math.max(end - overlap, start + 1);
    const nextSpace = src.indexOf(' ', start);
    if (nextSpace > 0 && nextSpace - start < 40) start = nextSpace + 1;
  }
  return out;
}

/** Simple concurrency limiter. */
export function limiter(max) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || !queue.length) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve().then(fn).then(resolve, reject).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
}

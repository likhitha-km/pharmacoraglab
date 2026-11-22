import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { q, one, many } from '../db/index.js';
import { parse, badRequest, notFound, encrypt, decrypt, pseudonym, maskPersonalInfo, randomToken } from '../lib/util.js';
import { requireOrg, requirePerm } from '../auth/session.js';
import { audit } from '../services/audit.js';
import { upsertDocument, searchPassages } from '../services/library.js';
import { INDIAN_BRANDS, INGREDIENT_ALIASES } from '../data/terminology.js';
import { resolveDrug } from '../pipeline/plan.js';

const r = Router();
r.use(requireOrg);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

// ─── Case datasets ──────────────────────────────────────────────────────────
export const FIELDS = {
  caseId: { label: 'Case number', words: ['case id', 'case number', 'case no', 'report id', 'icsr', 'safety report', 'ae number', 'reference', 'case ref'] },
  drug: { label: 'Medicine', required: true, words: ['suspect drug', 'drug name', 'drug', 'medicine', 'product', 'medicinal product', 'generic', 'brand'] },
  reaction: { label: 'Reaction', required: true, words: ['reaction', 'adverse event', 'event', 'adr', 'preferred term', 'meddra', 'side effect', 'pt'] },
  drugStartDate: { label: 'Medicine start date', words: ['drug start', 'medicine start', 'therapy start', 'treatment start', 'first dose', 'start of treatment', 'start of therapy'] },
  eventDate: { label: 'Reaction start date', words: ['onset', 'event date', 'reaction date', 'reaction start', 'event start'] },
  reportDate: { label: 'Report date', words: ['report date', 'receipt', 'received', 'date reported', 'initial'] },
  age: { label: 'Age (years)', words: ['age'] },
  sex: { label: 'Sex', words: ['sex', 'gender'] },
  serious: { label: 'Serious (yes/no)', words: ['serious'] },
  outcome: { label: 'Outcome', words: ['outcome', 'result'] },
  country: { label: 'Country', words: ['country', 'region', 'state'] },
  narrative: { label: 'Case description', words: ['narrative', 'description', 'summary', 'comment', 'details'] },
};

export function suggestMapping(headers) {
  const map = {};
  const used = new Set();
  for (const [field, def] of Object.entries(FIELDS)) {
    for (const w of def.words) {
      const h = headers.find((x) => !used.has(x) && x.toLowerCase().replace(/[_-]/g, ' ').includes(w));
      if (h) { map[field] = h; used.add(h); break; }
    }
  }
  return map;
}

export async function readTable(file) {
  const name = file.originalname.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt') || file.mimetype === 'text/csv') {
    const rows = parseCsv(file.buffer, { columns: true, skip_empty_lines: true, trim: true, bom: true, relax_column_count: true });
    return { headers: rows.length ? Object.keys(rows[0]) : [], rows };
  }
  if (name.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer);
    const ws = wb.worksheets[0];
    if (!ws) return { headers: [], rows: [] };
    const headers = [];
    ws.getRow(1).eachCell((c, i) => { headers[i - 1] = String(c.text || `Column ${i}`).trim(); });
    const rows = [];
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const o = {};
      headers.forEach((h, i) => { const v = row.getCell(i + 1).value; o[h] = v instanceof Date ? v.toISOString().slice(0, 10) : (v && typeof v === 'object' && 'text' in v ? v.text : v == null ? '' : String(v)); });
      if (Object.values(o).some((v) => String(v).trim())) rows.push(o);
    });
    return { headers: headers.filter(Boolean), rows };
  }
  throw badRequest('Please upload a CSV or Excel (.xlsx) file.');
}

export function parseDate(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // day first (India/UK convention)
  if (m) return valid(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  return null;
}
function valid(y, mo, d) {
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCMonth() === mo - 1 ? dt.toISOString().slice(0, 10) : null;
}
export const parseSex = (v) => { const s = String(v || '').trim().toLowerCase(); return ['m', 'male', '1', 'man', 'boy'].includes(s) ? 'Male' : ['f', 'female', '2', 'woman', 'girl'].includes(s) ? 'Female' : null; };
export const parseSerious = (v) => { const s = String(v || '').trim().toLowerCase(); if (['yes', 'y', 'true', '1', 'serious'].includes(s)) return true; if (['no', 'n', 'false', '0', 'non-serious', 'non serious', 'not serious'].includes(s)) return false; return null; };

const previews = new Map(); // token → { orgId, userId, file meta, headers, rows, at }
setInterval(() => { for (const [k, v] of previews) if (Date.now() - v.at > 30 * 60e3) previews.delete(k); }, 5 * 60e3).unref();

r.get('/datasets', requirePerm('data.view'), async (req, res) => {
  res.json(await many(`SELECT d.id, d.name, d.description, d.version, d.file_name, d.row_count, d.accepted_count, d.quality, d.status, d.created_at, u.name AS uploaded_by
    FROM case_datasets d LEFT JOIN users u ON u.id=d.uploaded_by WHERE d.org_id=$1 ORDER BY d.status, d.created_at DESC`, [req.ctx.orgId]));
});

r.post('/datasets/preview', requirePerm('data.upload'), upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a file to upload.');
  const { headers, rows } = await readTable(req.file);
  if (!rows.length) throw badRequest('The file has no rows.');
  if (rows.length > 50000) throw badRequest('Please upload at most 50,000 rows at a time.');
  const token = randomToken(16);
  previews.set(token, { orgId: req.ctx.orgId, userId: req.ctx.user.id, fileName: req.file.originalname, headers, rows, at: Date.now() });
  const sample = rows.slice(0, 5).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, maskPersonalInfo(String(v)).text.slice(0, 120)])));
  res.json({ token, fileName: req.file.originalname, rowCount: rows.length, headers, sample, suggested: suggestMapping(headers), fields: FIELDS });
});

r.post('/datasets', requirePerm('data.upload'), async (req, res) => {
  const b = parse(z.object({ token: z.string(), name: z.string().trim().min(2).max(120), description: z.string().max(500).optional(), mapping: z.record(z.string(), z.string()) }), req.body);
  const pv = previews.get(b.token);
  if (!pv || pv.orgId !== req.ctx.orgId || pv.userId !== req.ctx.user.id) throw badRequest('The upload has expired. Please choose the file again.');
  if (!b.mapping.drug || !b.mapping.reaction) throw badRequest('Choose which columns contain the medicine and the reaction.');
  for (const col of Object.values(b.mapping)) if (col && !pv.headers.includes(col)) throw badRequest(`Column "${col}" is not in the file.`);

  const prev = await one(`SELECT id, version FROM case_datasets WHERE org_id=$1 AND lower(name)=lower($2) AND status='active'`, [req.ctx.orgId, b.name]);
  const ds = await one(`INSERT INTO case_datasets (org_id, name, description, version, file_name, mapping, row_count, uploaded_by, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'importing') RETURNING *`,
    [req.ctx.orgId, b.name, b.description || null, (prev?.version || 0) + 1, pv.fileName, JSON.stringify(b.mapping), pv.rows.length, req.ctx.user.id]);

  // Resolve distinct medicine names once.
  const get = (row, f) => (b.mapping[f] ? String(row[b.mapping[f]] ?? '').trim() : '');
  const distinct = [...new Set(pv.rows.map((row) => get(row, 'drug').toLowerCase()).filter(Boolean))];
  const drugMap = new Map();
  for (const name of distinct.slice(0, 150)) {
    if (INDIAN_BRANDS[name]) drugMap.set(name, INDIAN_BRANDS[name][0]);
    else if (INGREDIENT_ALIASES[name]) drugMap.set(name, INGREDIENT_ALIASES[name]);
    else {
      try { const d = await resolveDrug(name); drugMap.set(name, d.resolved ? d.ingredients[0] : name); } catch { drugMap.set(name, name); }
    }
  }
  const rejected = [];
  const missing = Object.fromEntries(Object.keys(FIELDS).map((f) => [f, 0]));
  const seen = new Map();
  let accepted = 0; let duplicates = 0; let masked = 0;
  let minDate = null; let maxDate = null;
  for (let i = 0; i < pv.rows.length; i++) {
    const row = pv.rows[i];
    for (const f of Object.keys(FIELDS)) if (!get(row, f)) missing[f]++;
    const drug = get(row, 'drug'); const reaction = get(row, 'reaction');
    if (!drug || !reaction) { if (rejected.length < 200) rejected.push({ row: i + 2, reason: !drug ? 'Medicine is empty' : 'Reaction is empty' }); continue; }
    const age = get(row, 'age') ? Number(String(get(row, 'age')).replace(/[^\d.]/g, '')) : null;
    const flags = [];
    if (age != null && (!Number.isFinite(age) || age > 120)) flags.push('Age looks wrong');
    const eventDate = parseDate(get(row, 'eventDate'));
    const reportDate = parseDate(get(row, 'reportDate'));
    const drugStart = parseDate(get(row, 'drugStartDate'));
    if (get(row, 'drugStartDate') && !drugStart) flags.push('Medicine start date could not be read');
    if (drugStart && eventDate && drugStart > eventDate) flags.push('Medicine started after the reaction');
    if (get(row, 'eventDate') && !eventDate) flags.push('Reaction date could not be read');
    if (get(row, 'reportDate') && !reportDate) flags.push('Report date could not be read');
    if (eventDate && reportDate && eventDate > reportDate) flags.push('Reaction date is after report date');
    const d = reportDate || eventDate;
    if (d) { if (!minDate || d < minDate) minDate = d; if (!maxDate || d > maxDate) maxDate = d; }
    const drugNorm = drugMap.get(drug.toLowerCase()) || drug.toLowerCase();
    const reactionNorm = reaction.toLowerCase().replace(/\s+/g, ' ');
    const sex = parseSex(get(row, 'sex'));
    const caseKey = get(row, 'caseId') ? pseudonym(get(row, 'caseId'), req.ctx.orgId) : pseudonym(`${drugNorm}|${reactionNorm}|${age}|${sex}|${eventDate}`, req.ctx.orgId);
    const dupKey = `${caseKey}|${drugNorm}|${reactionNorm}`;
    const duplicateOf = seen.get(dupKey) || null;
    if (duplicateOf) { duplicates++; flags.push('Possible duplicate'); }
    let narrative = get(row, 'narrative');
    if (narrative) { const m = maskPersonalInfo(narrative); if (m.found.length) masked++; narrative = m.text; }
    const rec = await one(`INSERT INTO case_records (org_id, dataset_id, case_key, drug, drug_norm, reaction, reaction_norm, event_date, report_date, age, sex, serious, outcome, country, narrative_enc, flags, duplicate_of, drug_start_date)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
    [req.ctx.orgId, ds.id, caseKey, drug.slice(0, 200), drugNorm.slice(0, 200), reaction.slice(0, 300), reactionNorm.slice(0, 300), eventDate, reportDate,
      Number.isFinite(age) && age <= 120 ? age : null, sex, parseSerious(get(row, 'serious')), get(row, 'outcome').slice(0, 120) || null, get(row, 'country').slice(0, 80) || null,
      narrative ? encrypt(narrative) : null, JSON.stringify(flags), duplicateOf, drugStart]);
    if (!duplicateOf) seen.set(dupKey, rec.id);
    accepted++;
  }
  const n = pv.rows.length;
  const quality = {
    rows: n, accepted, rejected: n - accepted, rejectedRows: rejected.slice(0, 50), duplicates, personalInfoHidden: masked,
    missingPct: Object.fromEntries(Object.entries(missing).filter(([f]) => b.mapping[f]).map(([f, k]) => [FIELDS[f].label, Math.round((k / n) * 100)])),
    unmapped: Object.keys(FIELDS).filter((f) => !b.mapping[f]).map((f) => FIELDS[f].label),
    dateRange: minDate ? { from: minDate, to: maxDate } : null,
    medicines: distinct.length,
  };
  await q(`UPDATE case_datasets SET status='active', accepted_count=$2, quality=$3 WHERE id=$1`, [ds.id, accepted, JSON.stringify(quality)]);
  if (prev) await q(`UPDATE case_datasets SET status='superseded' WHERE id=$1`, [prev.id]);
  previews.delete(b.token);
  await audit(req.ctx, 'data.dataset_uploaded', { objectType: 'dataset', objectId: ds.id, summary: `Case dataset "${b.name}" v${ds.version} uploaded: ${accepted} of ${n} rows accepted`, details: { fileName: pv.fileName, quality: { ...quality, rejectedRows: undefined } } });
  res.status(201).json({ id: ds.id, quality });
});

r.get('/datasets/:id', requirePerm('data.view'), async (req, res) => {
  const ds = await one('SELECT * FROM case_datasets WHERE id=$1 AND org_id=$2', [req.params.id, req.ctx.orgId]);
  if (!ds) throw notFound();
  const rows = await many(`SELECT id, drug, drug_norm, reaction, event_date, report_date, age, sex, serious, outcome, country, flags, duplicate_of, narrative_enc
    FROM case_records WHERE dataset_id=$1 AND org_id=$2 ORDER BY created_at LIMIT 200`, [ds.id, req.ctx.orgId]);
  const top = await many(`SELECT drug_norm, reaction_norm, count(*)::int AS n FROM case_records WHERE dataset_id=$1 AND duplicate_of IS NULL GROUP BY 1,2 ORDER BY n DESC LIMIT 15`, [ds.id]);
  res.json({ ...ds, rows: rows.map(({ narrative_enc, ...x }) => ({ ...x, hasNarrative: !!narrative_enc })), topPairs: top });
});

r.get('/datasets/:id/records/:rid/narrative', requirePerm('data.view'), async (req, res) => {
  const rec = await one('SELECT narrative_enc FROM case_records WHERE id=$1 AND dataset_id=$2 AND org_id=$3', [req.params.rid, req.params.id, req.ctx.orgId]);
  if (!rec) throw notFound();
  await audit(req.ctx, 'data.case_description_viewed', { objectType: 'dataset', objectId: req.params.id, summary: 'Case description viewed', details: { record: req.params.rid } });
  res.json({ narrative: decrypt(rec.narrative_enc) });
});

r.delete('/datasets/:id', requirePerm('data.manage'), async (req, res) => {
  const ds = await one(`UPDATE case_datasets SET status='archived' WHERE id=$1 AND org_id=$2 RETURNING name`, [req.params.id, req.ctx.orgId]);
  if (!ds) throw notFound();
  await audit(req.ctx, 'data.dataset_archived', { objectType: 'dataset', objectId: req.params.id, summary: `Case dataset "${ds.name}" archived` });
  res.json({ ok: true });
});

// ─── Documents ──────────────────────────────────────────────────────────────
async function extractText(file) {
  const name = file.originalname.toLowerCase();
  if (name.endsWith('.pdf') || file.mimetype === 'application/pdf') {
    const { extractText: ex, getDocumentProxy } = await import('unpdf');
    const pdfDoc = await getDocumentProxy(new Uint8Array(file.buffer));
    const { text } = await ex(pdfDoc, { mergePages: true });
    return String(text);
  }
  if (/\.(txt|md|csv)$/.test(name) || file.mimetype.startsWith('text/')) return file.buffer.toString('utf8');
  throw badRequest('Please upload a PDF or text file.');
}

const DOC_KINDS = { regulatory: 'Regulatory notice', assessment: 'Internal assessment', literature: 'Literature', label: 'Product information', other: 'Other document' };

r.get('/documents', requirePerm('data.view'), async (req, res) => {
  res.json(await many(`SELECT d.id, d.title, d.source_name, d.study_type, d.jurisdiction, d.published_at, d.retrieved_at, d.metadata, u.name AS uploaded_by,
      (SELECT count(*)::int FROM chunks c WHERE c.document_id=d.id) AS passages
    FROM documents d LEFT JOIN users u ON u.id=d.uploaded_by WHERE d.org_id=$1 AND d.archived_at IS NULL ORDER BY d.retrieved_at DESC`, [req.ctx.orgId]));
});

r.post('/documents', requirePerm('data.upload'), upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a file to upload.');
  const b = parse(z.object({ title: z.string().trim().min(3).max(200), kind: z.enum(Object.keys(DOC_KINDS)).default('other'),
    jurisdiction: z.string().max(60).optional(), date: z.string().max(10).optional() }), req.body);
  const raw = (await extractText(req.file)).replace(/\u0000/g, '').trim();
  if (raw.length < 40) throw badRequest('No readable text was found in this file. Scanned images are not supported yet.');
  const masked = maskPersonalInfo(raw);
  const doc = await upsertDocument({
    orgId: req.ctx.orgId, sourceKind: 'organisation', sourceName: DOC_KINDS[b.kind], externalId: `upload-${randomToken(8)}`, title: b.title,
    publishedAt: b.date || null, jurisdiction: b.jurisdiction || null, license: 'Organisation document', studyType: DOC_KINDS[b.kind],
    content: masked.text.slice(0, 2_000_000), metadata: { fileName: req.file.originalname, personalInfoHidden: masked.found, kind: b.kind }, uploadedBy: req.ctx.user.id,
  });
  await audit(req.ctx, 'data.document_uploaded', { objectType: 'document', objectId: doc.id, summary: `Document "${b.title}" added to the library`, details: { fileName: req.file.originalname, personalInfoHidden: masked.found } });
  res.status(201).json({ id: doc.id, personalInfoHidden: masked.found });
});

r.delete('/documents/:id', requirePerm('data.manage'), async (req, res) => {
  const d = await one('UPDATE documents SET archived_at=now() WHERE id=$1 AND org_id=$2 RETURNING title', [req.params.id, req.ctx.orgId]);
  if (!d) throw notFound();
  await audit(req.ctx, 'data.document_archived', { objectType: 'document', objectId: req.params.id, summary: `Document "${d.title}" removed from the library` });
  res.json({ ok: true });
});

// ─── Evidence library (public sources + this organisation's documents) ──────
r.get('/library', async (req, res) => {
  const term = String(req.query.q || '').trim();
  const kind = req.query.kind ? [String(req.query.kind)] : null;
  if (term) {
    const hits = await searchPassages(term, { orgId: req.ctx.orgId, sourceKinds: kind, limit: 40 });
    const ids = [...new Set(hits.map((h) => h.document_id))];
    const docs = ids.length ? await many(`SELECT id, title, source_kind, source_name, study_type, url, published_at, jurisdiction, retrieved_at, org_id IS NOT NULL AS private FROM documents WHERE $1::jsonb ? id::text`, [JSON.stringify(ids)]) : [];
    const byId = new Map(docs.map((d) => [d.id, d]));
    const seen = new Set();
    return res.json(hits.filter((h) => byId.has(h.document_id) && !seen.has(h.document_id) && seen.add(h.document_id)).map((h) => ({ ...byId.get(h.document_id), passage: h.text, section: h.section })));
  }
  const params = [req.ctx.orgId];
  let where = '(d.org_id IS NULL OR d.org_id=$1) AND d.archived_at IS NULL';
  if (kind) { params.push(kind[0]); where += ` AND d.source_kind=$${params.length}`; }
  res.json(await many(`SELECT d.id, d.title, d.source_kind, d.source_name, d.study_type, d.url, d.published_at, d.jurisdiction, d.retrieved_at, d.org_id IS NOT NULL AS private,
      left(d.content, 300) AS passage FROM documents d WHERE ${where} ORDER BY d.retrieved_at DESC LIMIT 100`, params));
});

r.get('/library/:id', async (req, res) => {
  const d = await one('SELECT id, title, source_kind, source_name, study_type, url, doi, published_at, jurisdiction, license, content, metadata, retrieved_at, content_hash, org_id IS NOT NULL AS private FROM documents WHERE id=$1 AND (org_id IS NULL OR org_id=$2)', [req.params.id, req.ctx.orgId]);
  if (!d) throw notFound();
  res.json(d);
});

export default r;

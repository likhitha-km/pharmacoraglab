import { q, one, many, toVector } from '../db/index.js';
import { embed } from './embeddings.js';
import { chunkText, sha256 } from '../lib/util.js';

/**
 * Evidence library: documents split into passages with exact character
 * offsets, searchable by meaning and by keywords. org_id NULL = public
 * source shared by everyone; otherwise private to that organisation.
 */
export async function upsertDocument(doc, { chunk = { size: 900, overlap: 150 }, sections = null } = {}) {
  const content = String(doc.content || '').trim();
  if (!content) return null;
  const hash = sha256(content);
  const existing = await one(
    `SELECT id, content_hash FROM documents WHERE COALESCE(org_id,'00000000-0000-0000-0000-000000000000'::uuid) = COALESCE($1::uuid,'00000000-0000-0000-0000-000000000000'::uuid)
       AND source_name=$2 AND external_id=$3`, [doc.orgId || null, doc.sourceName, doc.externalId]);
  if (existing && existing.content_hash === hash) {
    await q('UPDATE documents SET retrieved_at=now() WHERE id=$1', [existing.id]);
    return { id: existing.id, changed: false, contentHash: hash };
  }
  let id;
  const values = [doc.orgId || null, doc.sourceKind, doc.sourceName, doc.externalId, doc.title, doc.url || null, doc.doi || null,
    doc.publishedAt || null, doc.jurisdiction || null, doc.license || null, doc.studyType || null, content, hash,
    JSON.stringify(doc.metadata || {}), doc.uploadedBy || null];
  if (existing) {
    id = existing.id;
    await q(`UPDATE documents SET source_kind=$1, title=$2, url=$3, doi=$4, published_at=$5, jurisdiction=$6, license=$7, study_type=$8,
             content=$9, content_hash=$10, metadata=$11, retrieved_at=now() WHERE id=$12`,
    [doc.sourceKind, doc.title, doc.url || null, doc.doi || null, doc.publishedAt || null, doc.jurisdiction || null,
      doc.license || null, doc.studyType || null, content, hash, JSON.stringify(doc.metadata || {}), id]);
    await q('DELETE FROM chunks WHERE document_id=$1', [id]);
  } else {
    const row = await one(`INSERT INTO documents (org_id, source_kind, source_name, external_id, title, url, doi, published_at, jurisdiction, license,
      study_type, content, content_hash, metadata, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`, values);
    id = row.id;
  }

  // Build passages. "sections" lets callers keep label sections separate.
  const pieces = [];
  if (sections) {
    for (const s of sections) {
      for (const c of chunkText(s.text, chunk)) pieces.push({ section: s.name, text: c.text, start: s.offset + c.start, end: s.offset + c.end });
    }
  } else {
    for (const c of chunkText(content, chunk)) pieces.push({ section: null, text: c.text, start: c.start, end: c.end });
  }
  const vectors = await embed(pieces.map((p) => `${doc.title}. ${p.text}`));
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    await q(`INSERT INTO chunks (document_id, org_id, seq, section, text, char_start, char_end, embedding) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, doc.orgId || null, i, p.section, p.text, p.start, p.end, vectors ? toVector(vectors[i]) : null]);
  }
  return { id, changed: true, contentHash: hash };
}

const STOP = new Set('a an and are as at be by for from has have in is it its of on or that the to was were with what which who whom this these those there their than then into any all can could should would may might does do did about over under between during after before more most such no not only other some very also how when where why reports report evidence drug drugs patients patient'.split(' '));

function lexicalQuery(text) {
  const words = String(text).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, '')).filter((w) => w.length > 2 && !STOP.has(w));
  const unique = [...new Set(words)].slice(0, 24);
  return unique.map((w) => w.replace(/-/g, ' & ')).map((w) => (w.includes('&') ? `(${w})` : w)).join(' | ');
}

/**
 * Combined search: meaning-based + keyword ranking fused by reciprocal rank.
 * filters: { orgId (required for private docs), documentIds?, sourceKinds?, includePublic=true, limit }
 */
export async function searchPassages(text, filters = {}) {
  const { orgId = null, documentIds = null, sourceKinds = null, includePublic = true, limit = 30 } = filters;
  const params = [];
  const where = [];
  // Tenant isolation is applied before ranking.
  params.push(orgId);
  where.push(includePublic ? `(c.org_id IS NULL OR c.org_id = $${params.length}::uuid)` : `c.org_id = $${params.length}::uuid`);
  where.push('d.archived_at IS NULL');
  if (documentIds) { params.push(JSON.stringify(documentIds)); where.push(`$${params.length}::jsonb ? d.id::text`); }
  if (sourceKinds) { params.push(JSON.stringify(sourceKinds)); where.push(`$${params.length}::jsonb ? d.source_kind`); }
  const whereSql = where.join(' AND ');

  const ranked = new Map();
  const add = (rows, kind) => rows.forEach((r, i) => {
    const cur = ranked.get(r.id) || { row: r, score: 0, via: new Set() };
    cur.score += 1 / (60 + i + 1);
    cur.via.add(kind);
    ranked.set(r.id, cur);
  });

  const vec = await embed([text], { isQuery: true });
  if (vec) {
    const p = [...params, toVector(vec[0])];
    const rows = await many(`SELECT c.id, c.document_id, c.seq, c.section, c.text, c.char_start, c.char_end, 1 - (c.embedding <=> $${p.length}) AS sim
      FROM chunks c JOIN documents d ON d.id = c.document_id WHERE ${whereSql} AND c.embedding IS NOT NULL
      ORDER BY c.embedding <=> $${p.length} LIMIT 60`, p);
    add(rows.filter((r) => r.sim > 0.35), 'meaning');
  }
  const lq = lexicalQuery(text);
  if (lq) {
    const p = [...params, lq];
    try {
      const rows = await many(`SELECT c.id, c.document_id, c.seq, c.section, c.text, c.char_start, c.char_end, ts_rank_cd(c.tsv, to_tsquery('english', $${p.length})) AS rank
        FROM chunks c JOIN documents d ON d.id = c.document_id WHERE ${whereSql} AND c.tsv @@ to_tsquery('english', $${p.length})
        ORDER BY rank DESC LIMIT 60`, p);
      add(rows, 'keywords');
    } catch (e) {
      console.warn('[library] keyword search skipped:', e.message);
    }
  }
  return [...ranked.values()].sort((a, b) => b.score - a.score).slice(0, limit)
    .map((x) => ({ ...x.row, score: x.score, via: [...x.via] }));
}

export async function getDocuments(ids) {
  if (!ids.length) return new Map();
  const rows = await many('SELECT * FROM documents WHERE $1::jsonb ? id::text', [JSON.stringify(ids)]);
  return new Map(rows.map((r) => [r.id, r]));
}

import PDFDocument from 'pdfkit';
import { Document, Packer, Paragraph, HeadingLevel, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, ExternalHyperlink } from 'docx';
import { q, one, many } from '../db/index.js';
import { fileSha256, hashObject, badRequest } from '../lib/util.js';
import { audit, recentActivity } from '../services/audit.js';

const STANCE = { supporting: 'Supporting', contradicting: 'Contradicting', inconclusive: 'Inconclusive' };
const STATUS = { draft: 'Draft', in_progress: 'In progress', pending_review: 'Pending review', changes_requested: 'Changes requested', reviewed: 'Reviewed', archived: 'Archived' };
const CLAIM_STATUS = { supported: 'checked', endorsed: 'confirmed by reviewer', partly: 'needs confirmation', guidance: '' };
/**
 * Optional parts of a brief download. The header, disclaimer, question, assessment,
 * findings, statement-checking summary and method/fingerprint are always included,
 * and anything left out is named in the document itself. Evidence is all-or-nothing
 * across stances, so a download can never keep supporting evidence and drop the
 * contradicting evidence.
 */
export const BRIEF_SECTIONS = {
  figures: 'Key figures and how they were calculated',
  quality: 'Data quality notes',
  coverage: 'Sources searched',
  evidence: 'Evidence passages',
  setAside: 'Sources set aside',
  removed: 'Statements removed by the fact-checker',
  reviews: 'Review history',
};
export function briefOptions(sections, evidence) {
  const keys = Object.keys(BRIEF_SECTIONS);
  const chosen = sections == null ? keys : String(sections).split(',').map((x) => x.trim()).filter((x) => keys.includes(x));
  const detail = ['full', 'list'].includes(evidence) ? evidence : 'full';
  return { sections: new Set(chosen), evidence: detail, omitted: keys.filter((k) => !chosen.includes(k)).map((k) => BRIEF_SECTIONS[k]) };
}
const ALL_SECTIONS = briefOptions();
const omittedNote = (o) => (o.omitted.length ? `Left out of this download at the requester's choice: ${o.omitted.join('; ')}. The complete investigation record contains everything.` : null);

const fmtDate = (d) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—');

async function collect(ctx, inv, version) {
  const brief = await one('SELECT * FROM briefs WHERE investigation_id=$1 AND version=$2', [inv.id, version]);
  if (!brief) throw badRequest('There is no brief to export yet. Run the investigation first.');
  const run = brief.run_id ? await one('SELECT * FROM runs WHERE id=$1', [brief.run_id]) : null;
  const evidence = run ? await many('SELECT * FROM evidence_items WHERE run_id=$1 ORDER BY included DESC, length(ref), ref', [run.id]) : [];
  const reviews = await many(`SELECT ra.*, u.name AS actor FROM review_actions ra JOIN users u ON u.id=ra.actor_id WHERE ra.investigation_id=$1 ORDER BY ra.created_at`, [inv.id]);
  const versions = await many(`SELECT b.version, b.origin, b.change_note, b.created_at, u.name AS created_by FROM briefs b LEFT JOIN users u ON u.id=b.created_by WHERE b.investigation_id=$1 ORDER BY b.version`, [inv.id]);
  const org = await one('SELECT name FROM organisations WHERE id=$1', [inv.org_id]);
  const owner = await one('SELECT name FROM users WHERE id=$1', [inv.owner_id]);
  const activity = await recentActivity(inv.org_id, { objectType: 'investigation', objectId: inv.id, limit: 200 });
  const approval = [...reviews].reverse().find((r) => r.action === 'approved' && r.brief_version === version)
    || (inv.status === 'reviewed' ? [...reviews].reverse().find((r) => r.action === 'approved') : null);
  return { brief, content: brief.content, run, evidence, reviews, versions, org, owner, activity, approval };
}

function claimLine(c) {
  const refs = c.refs?.length ? ` [${c.refs.join(', ')}]` : '';
  const who = c.origin === 'reviewer' ? ' (reviewer wording)' : '';
  const st = CLAIM_STATUS[c.status] ? ` — ${CLAIM_STATUS[c.status]}` : '';
  return `${c.text}${refs}${who}${st}`;
}

// ─── PDF ────────────────────────────────────────────────────────────────────
function pdf(inv, d, o = ALL_SECTIONS) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true, info: { Title: `${inv.ref} — ${inv.title}`, Author: d.org.name, Subject: 'Drug safety investigation brief' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const ink = '#1d2633'; const muted = '#5b6675'; const accent = '#0f5c6e';
    const h1 = (t) => { doc.moveDown(0.6).font('Helvetica-Bold').fontSize(13).fillColor(accent).text(t).moveDown(0.3).fillColor(ink); };
    const p = (t, o = {}) => doc.font(o.bold ? 'Helvetica-Bold' : o.italic ? 'Helvetica-Oblique' : 'Helvetica').fontSize(o.size || 10).fillColor(o.color || ink).text(t, { lineGap: 2, ...o });
    const bullet = (t) => { doc.font('Helvetica').fontSize(10).fillColor(ink).text(`•  ${t}`, { indent: 6, lineGap: 2 }); doc.moveDown(0.15); };

    doc.font('Helvetica-Bold').fontSize(9).fillColor(muted).text(`${d.org.name.toUpperCase()}  ·  DRUG SAFETY INVESTIGATION BRIEF`);
    doc.moveDown(0.5).font('Helvetica-Bold').fontSize(18).fillColor(ink).text(inv.title);
    doc.moveDown(0.3);
    p(`${inv.ref}  ·  Version ${d.brief.version}  ·  Status: ${STATUS[inv.status] || inv.status}  ·  Owner: ${d.owner?.name || '—'}`, { color: muted, size: 9 });
    p(`Prepared ${fmtDate(d.brief.created_at)}${d.approval ? `  ·  Approved by ${d.approval.actor} on ${fmtDate(d.approval.created_at)}` : '  ·  Not yet approved'}`, { color: muted, size: 9 });
    doc.moveDown(0.4);
    p('This brief supports expert review. It is not a regulatory submission and does not establish that the medicine causes the reaction.', { color: muted, size: 8.5, italic: true });
    if (omittedNote(o)) { doc.moveDown(0.2); p(omittedNote(o), { color: accent, size: 8.5, italic: true }); }

    h1('Question and scope');
    p(d.content.question);
    p(`Scope: ${d.content.scope}`, { color: muted, size: 9.5 });
    h1('Assessment');
    p(d.content.assessment?.label || '—', { bold: true, size: 11 });
    p(d.content.assessment?.rationale || '');
    if (d.content.attention?.reasons?.length) {
      doc.moveDown(0.3); p(`Suggested priority: ${d.content.attention.level}`, { bold: true });
      d.content.attention.reasons.forEach(bullet);
    }
    for (const s of d.content.sections) {
      if (!s.claims.length) continue;
      h1(s.title);
      s.claims.forEach((c) => bullet(claimLine(c)));
    }
    const v = d.content.verification || {};
    h1('Statement checking');
    p(`${v.supported ?? 0} of ${v.statements ?? 0} factual statements were checked against their cited sources${v.partly ? `; ${v.partly} still need confirmation` : ''}${v.removed ? `; ${v.removed} were removed because the sources did not support them` : ''}.`);
    if (o.sections.has('removed') && d.content.removed?.length) d.content.removed.slice(0, 10).forEach((r) => bullet(`Removed: "${r.text}" — ${r.reason}`));

    const metrics = d.run?.analysis?.metrics || [];
    if (o.sections.has('figures') && metrics.length) {
      h1('Key figures');
      for (const m of metrics) { p(`[${m.id}] ${m.label}: ${m.display}`, { bold: true, size: 9.5 }); p(`How calculated: ${m.explanation}`, { color: muted, size: 8.5 }); doc.moveDown(0.2); }
    }
    const flags = d.run?.analysis?.quality?.flags || [];
    if (o.sections.has('quality') && flags.length) { h1('Data quality notes'); flags.forEach((f) => bullet(f.text)); }
    if (o.sections.has('coverage')) {
      h1('Sources searched');
      (d.run?.coverage || []).forEach((c) => bullet(`${c.source}: ${c.status} — ${c.detail}`));
    }
    if (o.sections.has('evidence')) {
      h1(o.evidence === 'list' ? 'Evidence (list)' : 'Evidence');
      for (const e of d.evidence.filter((x) => x.included)) {
        p(`[${e.ref}] ${STANCE[e.stance] || e.stance} · ${e.study_type || e.source_kind} · ${e.published_at || 'undated'}`, { bold: true, size: 9.5 });
        p(e.title, { size: 9.5 });
        if (o.evidence === 'full') p(`"${e.passage.slice(0, 600)}${e.passage.length > 600 ? '…' : ''}"`, { color: muted, size: 8.5 });
        if (e.url) p(e.url, { color: accent, size: 8, link: e.url, underline: true });
        doc.moveDown(0.35);
      }
    }
    const ex = d.evidence.filter((x) => !x.included);
    if (o.sections.has('setAside') && ex.length) {
      h1('Sources set aside');
      const by = ex.reduce((m, e) => { m[e.exclusion_reason] = (m[e.exclusion_reason] || 0) + 1; return m; }, {});
      Object.entries(by).forEach(([reason, n]) => bullet(`${n} × ${reason}`));
    }
    if (o.sections.has('reviews') && d.reviews.length) {
      h1('Review history');
      d.reviews.filter((r) => !r.claim_id).forEach((r) => bullet(`${fmtDate(r.created_at)} — ${r.actor}: ${r.action.replace(/_/g, ' ')}${r.reason ? ` — "${r.reason}"` : ''}`));
    }
    h1('Method and reproducibility');
    p(`Prepared from run ${d.run?.run_number ?? '—'} (data retrieved ${fmtDate(d.run?.finished_at)}). Figures were calculated by fixed, tested methods (version ${d.run?.analysis?.methodVersion || '—'}). ${d.content.writtenBy === 'assisted' ? 'Text was drafted with automated assistance; every statement was checked against its cited source and changes by people are marked.' : 'Text was built directly from the figures and source passages.'}`);
    p(`Record fingerprint: ${d.run?.fingerprint || '—'}`, { color: muted, size: 8 });
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // writing inside the margin must not add a page
      doc.font('Helvetica').fontSize(7.5).fillColor(muted).text(`${inv.ref} · version ${d.brief.version} · page ${i + 1} of ${range.count}`, 50, doc.page.height - 35, { align: 'center', width: doc.page.width - 100, lineBreak: false });
    }
    doc.end();
  });
}

// ─── Word ───────────────────────────────────────────────────────────────────
async function docx(inv, d, o = ALL_SECTIONS) {
  const H = (t) => new Paragraph({ text: t, heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 100 } });
  const P = (t, o = {}) => new Paragraph({ children: [new TextRun({ text: t, ...o })], spacing: { after: 80 } });
  const B = (t) => new Paragraph({ text: t, bullet: { level: 0 }, spacing: { after: 60 } });
  const cell = (t, bold = false) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: String(t ?? ''), bold, size: 18 })] })] });
  const children = [
    P(`${d.org.name} · Drug safety investigation brief`, { color: '5B6675', size: 18 }),
    new Paragraph({ text: inv.title, heading: HeadingLevel.TITLE }),
    P(`${inv.ref} · Version ${d.brief.version} · Status: ${STATUS[inv.status] || inv.status} · Owner: ${d.owner?.name || '—'}`, { size: 18, color: '5B6675' }),
    P(d.approval ? `Approved by ${d.approval.actor} on ${fmtDate(d.approval.created_at)}` : 'Not yet approved', { size: 18, color: '5B6675' }),
    P('This brief supports expert review. It is not a regulatory submission and does not establish that the medicine causes the reaction.', { italics: true, size: 17, color: '5B6675' }),
    ...(omittedNote(o) ? [P(omittedNote(o), { italics: true, size: 17, color: '0F5C6E' })] : []),
    H('Question and scope'), P(d.content.question), P(`Scope: ${d.content.scope}`, { color: '5B6675' }),
    H('Assessment'), P(d.content.assessment?.label || '—', { bold: true }), P(d.content.assessment?.rationale || ''),
  ];
  if (d.content.attention?.reasons?.length) { children.push(P(`Suggested priority: ${d.content.attention.level}`, { bold: true })); d.content.attention.reasons.forEach((r) => children.push(B(r))); }
  for (const s of d.content.sections) { if (!s.claims.length) continue; children.push(H(s.title)); s.claims.forEach((c) => children.push(B(claimLine(c)))); }
  const v = d.content.verification || {};
  children.push(H('Statement checking'), P(`${v.supported ?? 0} of ${v.statements ?? 0} factual statements were checked against their cited sources${v.partly ? `; ${v.partly} still need confirmation` : ''}${v.removed ? `; ${v.removed} were removed` : ''}.`));
  if (o.sections.has('removed') && d.content.removed?.length) d.content.removed.slice(0, 10).forEach((r) => children.push(B(`Removed: "${r.text}" — ${r.reason}`)));
  const metrics = d.run?.analysis?.metrics || [];
  if (o.sections.has('figures') && metrics.length) {
    children.push(H('Key figures'));
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [
      new TableRow({ children: [cell('Ref', true), cell('Figure', true), cell('Value', true), cell('How calculated', true)] }),
      ...metrics.map((m) => new TableRow({ children: [cell(m.id), cell(m.label), cell(m.display), cell(m.explanation)] })),
    ] }));
  }
  const flags = d.run?.analysis?.quality?.flags || [];
  if (o.sections.has('quality') && flags.length) { children.push(H('Data quality notes')); flags.forEach((f) => children.push(B(f.text))); }
  if (o.sections.has('coverage')) {
    children.push(H('Sources searched'));
    (d.run?.coverage || []).forEach((c) => children.push(B(`${c.source}: ${c.status} — ${c.detail}`)));
  }
  if (o.sections.has('evidence')) {
    const full = o.evidence === 'full';
    children.push(H(full ? 'Evidence' : 'Evidence (list)'));
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [
      new TableRow({ children: [cell('Ref', true), cell('Stance', true), cell('Source', true), ...(full ? [cell('Passage', true)] : [])] }),
      ...d.evidence.filter((x) => x.included).map((e) => new TableRow({ children: [cell(e.ref), cell(STANCE[e.stance] || e.stance),
        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${e.title} (${e.study_type || e.source_kind}, ${e.published_at || 'undated'})`, size: 18 })] }),
          ...(e.url ? [new Paragraph({ children: [new ExternalHyperlink({ link: e.url, children: [new TextRun({ text: 'Open source', style: 'Hyperlink', size: 16 })] })] })] : [])] }),
        ...(full ? [cell(e.passage.slice(0, 500))] : [])] })),
    ] }));
  }
  const ex = d.evidence.filter((x) => !x.included);
  if (o.sections.has('setAside') && ex.length) {
    children.push(H('Sources set aside'));
    const by = ex.reduce((m, e) => { m[e.exclusion_reason] = (m[e.exclusion_reason] || 0) + 1; return m; }, {});
    Object.entries(by).forEach(([reason, n]) => children.push(B(`${n} × ${reason}`)));
  }
  if (o.sections.has('reviews') && d.reviews.length) { children.push(H('Review history')); d.reviews.filter((r) => !r.claim_id).forEach((r) => children.push(B(`${fmtDate(r.created_at)} — ${r.actor}: ${r.action.replace(/_/g, ' ')}${r.reason ? ` — "${r.reason}"` : ''}`))); }
  children.push(H('Method and reproducibility'), P(`Prepared from run ${d.run?.run_number ?? '—'} (data retrieved ${fmtDate(d.run?.finished_at)}). Figures were calculated by fixed, tested methods (version ${d.run?.analysis?.methodVersion || '—'}). Record fingerprint: ${d.run?.fingerprint || '—'}.`));
  const document = new Document({ creator: d.org.name, title: `${inv.ref} — ${inv.title}`, sections: [{ properties: {}, children }] });
  return Packer.toBuffer(document);
}

// ─── Complete record ────────────────────────────────────────────────────────
function record(inv, d) {
  const body = {
    recordType: 'PharmacoRAG investigation record',
    exportedAt: new Date().toISOString(),
    investigation: { id: inv.id, ref: inv.ref, title: inv.title, question: inv.question, objective: inv.objective, status: inv.status, priority: inv.priority, createdAt: inv.created_at, owner: d.owner?.name, organisation: d.org.name },
    plan: d.run?.plan || inv.plan,
    run: d.run ? { number: d.run.run_number, trigger: d.run.trigger, status: d.run.status, startedAt: d.run.started_at, finishedAt: d.run.finished_at, steps: d.run.steps, coverage: d.run.coverage, engine: d.run.engine, fingerprint: d.run.fingerprint, diff: d.run.diff } : null,
    cohort: d.run?.cohort || null,
    analysis: d.run?.analysis || null,
    evidence: d.evidence.map((e) => ({ ref: e.ref, included: e.included, exclusionReason: e.exclusion_reason, kind: e.source_kind, source: e.source_name, title: e.title, url: e.url, published: e.published_at, design: e.study_type, quality: e.quality_tier, stance: e.stance, stanceReason: e.stance_reason, passage: e.passage, contentHash: e.content_hash, retrievalReason: e.retrieval_reason, metadata: e.metadata })),
    brief: { version: d.brief.version, origin: d.brief.origin, createdAt: d.brief.created_at, content: d.content },
    briefVersions: d.versions,
    reviewHistory: d.reviews.map((r) => ({ at: r.created_at, by: r.actor, action: r.action, claim: r.claim_id, reason: r.reason, briefVersion: r.brief_version })),
    activity: d.activity.map((a) => ({ seq: Number(a.seq), at: a.created_at, by: a.actor_email, action: a.action, summary: a.summary })),
  };
  body.recordHash = hashObject(body);
  return Buffer.from(JSON.stringify(body, null, 2));
}

export async function exportInvestigation(ctx, inv, version, format, opts = ALL_SECTIONS) {
  const d = await collect(ctx, inv, version);
  const base = `${inv.ref}-v${version}`;
  let file;
  if (format === 'pdf') file = { buffer: await pdf(inv, d, opts), contentType: 'application/pdf', fileName: `${base}.pdf` };
  else if (format === 'docx') file = { buffer: await docx(inv, d, opts), contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', fileName: `${base}.docx` };
  else file = { buffer: record(inv, d), contentType: 'application/json', fileName: `${base}-record.json` };
  const hash = fileSha256(file.buffer);
  await q('INSERT INTO exports (org_id, investigation_id, brief_version, format, file_name, sha256, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [inv.org_id, inv.id, version, format, file.fileName, hash, ctx.user.id]);
  await audit(ctx, 'report.downloaded', { objectType: 'investigation', objectId: inv.id, summary: `${inv.ref} v${version} downloaded as ${format.toUpperCase()}${format !== 'json' && opts.omitted.length ? ` (${opts.omitted.length} optional part${opts.omitted.length === 1 ? '' : 's'} left out)` : ''}`,
    details: { fileName: file.fileName, sha256: hash, ...(format !== 'json' ? { sections: [...opts.sections], evidence: opts.evidence, omitted: opts.omitted } : {}) } });
  return file;
}

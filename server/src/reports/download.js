/**
 * Customisable report downloads. One computed report (already limited to what the
 * person may see) is rendered as PDF (with charts), Excel (a sheet per section),
 * CSV or JSON. People choose the sections and what to include; what can never be
 * left out is the scope (period, filters, who it was prepared for) and the
 * screening caveat, so a downloaded figure is never separated from its context.
 */
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { WIDGETS } from './insights.js';
import { hashObject } from '../lib/util.js';

export const REPORT_FORMATS = ['pdf', 'xlsx', 'csv', 'json'];
export const REPORT_OPTIONS = ['descriptions', 'notes', 'charts', 'tables'];
const BY_ID = new Map(WIDGETS.map((w) => [w.id, w]));

const CAVEAT = 'Reporting ratios come from spontaneous reports and flag patterns worth reviewing; they do not show that a medicine causes a reaction. Estimated costs are indicative.';

/** How each section is calculated, for the optional notes appendix. */
export const METHOD_NOTES = {
  kpis: 'Open means draft, in progress, changes requested or waiting for review. Overdue means past its due date and not signed off or archived. "Signed off in the period" counts investigations with an approval dated inside the period.',
  status_mix: 'Current status of every investigation that matches the filters. Archived investigations are left out unless "include archived" is on.',
  priority_open: 'Open investigations only, grouped by priority and split by stage.',
  throughput: 'Investigations created, briefs sent for review and briefs approved, counted by the date of each action. Weekly for periods up to 26 weeks, otherwise monthly.',
  signal_strength: 'Reporting odds ratio (ROR) with its 95% range from the FAERS two-by-two table of each investigation’s latest finished run. Evans screening criteria: PRR at least 2, chi-squared at least 4 and at least 3 reports. Each ratio is re-calculated by an independent implementation; the last column shows whether it matched.',
  assessment_mix: 'The evidence-strength judgement in each investigation’s latest brief version.',
  evidence_balance: 'Passages kept in each investigation’s latest finished run, by whether they support, contradict or do not settle the association.',
  source_mix: 'Passages kept in latest finished runs, by the type of source they came from.',
  verification: 'Statement outcomes from the fact-checker in each investigation’s latest brief, and the outcome of the independent re-calculation of ratios in latest runs.',
  top_medicines: 'Medicines named in investigation plans (top 10).',
  top_reactions: 'Reactions named in investigation plans (top 10).',
  run_outcomes: 'Agent runs started in the period, by outcome. Typical run time is the median of finished, person-started runs.',
  review_turnaround: 'Days from the latest submission to each review decision made in the period, decisions by kind, and how long briefs now waiting have waited.',
  workload: 'Open investigations per owner, by stage.',
  audit_activity: 'Entries in the tamper-evident activity log, grouped by kind of action.',
  usage_cost: 'Runs and language-model requests per month for the whole organisation, with the estimated cost from published per-token prices.',
};

export function normaliseOptions(include, orientation) {
  const list = include == null ? REPORT_OPTIONS : String(include).split(',').map((s) => s.trim()).filter((s) => REPORT_OPTIONS.includes(s));
  const o = Object.fromEntries(REPORT_OPTIONS.map((k) => [k, list.includes(k)]));
  if (!o.charts && !o.tables) o.tables = true; // a section always shows its figures somehow
  o.orientation = orientation === 'landscape' ? 'landscape' : 'portrait';
  return o;
}

const STATUS_WORD = { draft: 'Draft', in_progress: 'In progress', changes_requested: 'Changes requested', pending_review: 'Waiting for review', reviewed: 'Signed off', archived: 'Archived' };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Plain-language lines that state exactly what the figures cover. Always included. */
export function scopeLines(meta, f) {
  const presets = { 30: 'last 30 days', 90: 'last 90 days', 182: 'last 6 months', 365: 'last 12 months' };
  const period = f.period === 'custom' ? 'custom dates' : presets[f.period] || `last ${f.period} days`;
  return [
    ['Period', `${f.from} to ${f.to} (${period})`],
    ['Investigations', f.owner === 'me' ? 'Only those I own' : f.owner === 'all' ? 'All I can see' : 'One owner'],
    ['Priority', f.priority?.length ? f.priority.map(cap).join(', ') : 'Any'],
    ['Status', f.status?.length ? f.status.map((s) => STATUS_WORD[s] || s).join(', ') : (f.includeArchived ? 'Any, including archived' : 'Any except archived')],
    ['Medicine', f.medicine || 'Any'],
    ['Prepared for', `${meta.userName}${meta.roleName ? ` (${meta.roleName})` : ''}, ${meta.orgName || ''}`.replace(/, $/, '')],
    ['Generated', `${meta.generatedAt.slice(0, 16).replace('T', ' ')} UTC`],
    ['Visibility', 'Figures count only the investigations this person may see. Sections their role does not include are marked as not available.'],
  ];
}

/** The sections, in the order chosen, with their status and table rows. */
export function sections(report, widgetIds) {
  return widgetIds.filter((id) => BY_ID.has(id) && report.results[id]).map((id) => {
    const w = BY_ID.get(id);
    const res = report.results[id];
    const status = res.locked ? 'locked' : res.error ? 'error' : res.rows?.length ? 'ok' : 'empty';
    return { id, title: w.title, description: w.description, status, message: res.locked ? 'Not available for your role.' : res.error || (status === 'empty' ? 'Nothing in this period for these filters.' : null), rows: res.rows || [], res };
  });
}

// ─── CSV ────────────────────────────────────────────────────────────────────
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // stop spreadsheet formula injection
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
function csv(name, meta, report, secs, o) {
  const lines = [[name], ...scopeLines(meta, report.filters), []];
  for (const s of secs) {
    lines.push([s.title]);
    if (o.descriptions) lines.push([s.description]);
    if (s.status !== 'ok') lines.push([s.message]);
    else { const cols = Object.keys(s.rows[0]); lines.push(cols, ...s.rows.map((r) => cols.map((c) => r[c]))); }
    if (o.notes && METHOD_NOTES[s.id]) lines.push([`How calculated: ${METHOD_NOTES[s.id]}`]);
    lines.push([]);
  }
  lines.push([CAVEAT]);
  return Buffer.from(`﻿${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}`);
}

// ─── JSON ───────────────────────────────────────────────────────────────────
function json(name, meta, report, secs, o) {
  const body = {
    reportType: 'PharmacoRAG report',
    name, generatedAt: meta.generatedAt,
    preparedFor: { name: meta.userName, role: meta.roleName, organisation: meta.orgName },
    filters: report.filters,
    scope: Object.fromEntries(scopeLines(meta, report.filters)),
    sections: secs.map((s) => ({ id: s.id, title: s.title, ...(o.descriptions ? { description: s.description } : {}), status: s.status, ...(s.message ? { message: s.message } : {}),
      rows: s.rows, ...(o.notes ? { howCalculated: METHOD_NOTES[s.id] } : {}) })),
    caveat: CAVEAT,
  };
  body.contentHash = hashObject(body);
  return Buffer.from(JSON.stringify(body, null, 2));
}

// ─── Excel ──────────────────────────────────────────────────────────────────
async function xlsx(name, meta, report, secs, o) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PharmacoRAG'; wb.title = name; wb.created = new Date(meta.generatedAt);
  const ink = { argb: 'FF130E30' };
  const headFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE228' } };
  const about = wb.addWorksheet('About this report');
  about.columns = [{ width: 22 }, { width: 100 }];
  about.addRow([name]).font = { bold: true, size: 16, color: ink };
  about.addRow([]);
  for (const [k, v] of scopeLines(meta, report.filters)) { const r = about.addRow([k, v]); r.getCell(1).font = { bold: true }; r.getCell(2).alignment = { wrapText: true, vertical: 'top' }; }
  about.addRow([]);
  about.addRow(['Sections']).font = { bold: true, size: 12 };
  const used = new Set(['about this report']);
  const sheetName = (t) => {
    let base = t.replace(/[[\]:*?/\\]/g, ' ').slice(0, 28).trim(); let n = base; let i = 2;
    while (used.has(n.toLowerCase())) n = `${base.slice(0, 26)} ${i++}`;
    used.add(n.toLowerCase()); return n;
  };
  const names = secs.map((s) => sheetName(s.title));
  secs.forEach((s, i) => {
    const r = about.addRow([`${i + 1}. ${s.title}`, s.status === 'ok' ? `Sheet "${names[i]}" · ${s.rows.length} row${s.rows.length === 1 ? '' : 's'}` : s.message]);
    r.getCell(1).value = { text: `${i + 1}. ${s.title}`, hyperlink: `#'${names[i]}'!A1` };
    r.getCell(1).font = { color: { argb: 'FF5B4FD6' }, underline: true };
  });
  about.addRow([]);
  const c = about.addRow(['Caveat', CAVEAT]); c.getCell(1).font = { bold: true }; c.getCell(2).alignment = { wrapText: true };

  secs.forEach((s, i) => {
    const ws = wb.addWorksheet(names[i]);
    ws.addRow([s.title]).font = { bold: true, size: 14, color: ink };
    if (o.descriptions) ws.addRow([s.description]).font = { italic: true, color: { argb: 'FF5B6675' } };
    ws.addRow([`${report.filters.from} to ${report.filters.to} · prepared for ${meta.userName}`]).font = { size: 9, color: { argb: 'FF5B6675' } };
    ws.addRow([]);
    if (s.status !== 'ok') { ws.addRow([s.message]); ws.getColumn(1).width = 60; } else {
      const cols = Object.keys(s.rows[0]);
      const head = ws.addRow(cols);
      head.eachCell((cell) => { cell.font = { bold: true, color: ink }; cell.fill = headFill; cell.border = { bottom: { style: 'thin' } }; });
      const headAt = head.number;
      for (const row of s.rows) ws.addRow(cols.map((k) => row[k] ?? null));
      ws.views = [{ state: 'frozen', ySplit: headAt }];
      ws.autoFilter = { from: { row: headAt, column: 1 }, to: { row: headAt + s.rows.length, column: cols.length } };
      cols.forEach((k, j) => {
        const longest = Math.max(k.length, ...s.rows.map((r) => String(r[k] ?? '').length));
        ws.getColumn(j + 1).width = Math.min(60, Math.max(10, longest + 2));
      });
    }
    if (o.notes && METHOD_NOTES[s.id]) {
      ws.addRow([]);
      const n = ws.addRow([`How calculated: ${METHOD_NOTES[s.id]}`]);
      n.font = { size: 9, color: { argb: 'FF5B6675' } };
    }
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ─── PDF ────────────────────────────────────────────────────────────────────
const PALETTE = ['#5b4fd6', '#b07800', '#d0459a', '#1f9d55', '#2a86c9', '#e2573b'];
const INK = '#130e30'; const MUTED = '#5b6675'; const RULE = '#d9d6e3'; const SOFT = '#f4f3f8';
const RANK = new Set(['status_mix', 'assessment_mix', 'source_mix', 'top_medicines', 'top_reactions']);
const STACKED = new Set(['priority_open', 'workload', 'evidence_balance', 'run_outcomes', 'audit_activity']);
const fmt = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? v.toLocaleString('en-GB') : String(Math.round(v * 100) / 100)) : String(v ?? '—'));

/** Summary tiles for the sections that have headline figures. */
function tilesFor(s) {
  const r = s.res;
  if (s.id === 'kpis') return r.figures.map((f) => [f.label, fmt(f.value)]);
  if (s.id === 'run_outcomes') return [['Runs in the period', fmt(r.summary.runs)], ['Finished', r.summary.successPct == null ? '—' : `${r.summary.successPct}%`], ['Typical run time', r.summary.medianMinutes == null ? '—' : `${r.summary.medianMinutes} min`]];
  if (s.id === 'review_turnaround') { const m = r.summary; const d = (x) => (x == null ? '—' : `${x} d`); return [['Decisions in the period', fmt(m.decisions)], ['Typical time to decision', d(m.medianDays)], ['9 in 10 decided within', d(m.p90Days)], ['Waiting now', fmt(m.waiting)]]; }
  if (s.id === 'usage_cost') return [['Runs', fmt(r.total.runs)], ['Language-model requests', fmt(r.total.calls)], ['Estimated cost', `$${r.total.usd.toFixed(2)}`]];
  if (s.id === 'verification') return [['Statements confirmed', r.confirmedPct == null ? '—' : `${r.confirmedPct}%`], ...r.reproduction.map((p) => [p.label, fmt(p.value)])];
  return null;
}

function pdf(name, meta, report, secs, o) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: o.orientation, margin: 48, bufferPages: true, info: { Title: name, Author: meta.orgName || 'PharmacoRAG', Subject: 'PharmacoRAG report', Creator: 'PharmacoRAG' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const L = doc.page.margins.left;
    const W = doc.page.width - L - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom - 14;
    const need = (h) => { if (doc.y + h > bottom()) doc.addPage(); };
    const text = (t, opt = {}) => doc.font(opt.bold ? 'Helvetica-Bold' : opt.italic ? 'Helvetica-Oblique' : 'Helvetica').fontSize(opt.size || 9.5).fillColor(opt.color || INK).text(t, opt.x ?? L, opt.y, { width: opt.width ?? W, lineGap: 1.5, ...opt.o });

    // Cover block
    text((meta.orgName || 'PharmacoRAG').toUpperCase() + '  ·  REPORT', { bold: true, size: 8.5, color: MUTED });
    doc.moveDown(0.4);
    text(name, { bold: true, size: 20 });
    doc.moveDown(0.5);
    const lines = scopeLines(meta, report.filters);
    for (const [k, v] of lines) {
      const y = doc.y;
      text(k, { bold: true, size: 8.5, color: MUTED, width: 90 });
      const h1 = doc.y - y;
      text(v, { size: 8.5, x: L + 95, y, width: W - 95 });
      doc.y = Math.max(doc.y, y + h1);
      doc.x = L;
    }
    doc.moveDown(0.5);
    text(`Contents: ${secs.map((s, i) => `${i + 1}. ${s.title}`).join('   ')}`, { size: 8.5, color: MUTED });
    doc.moveDown(0.6);
    doc.moveTo(L, doc.y).lineTo(L + W, doc.y).lineWidth(0.6).strokeColor(RULE).stroke();
    doc.moveDown(0.8);

    const tiles = (pairs) => {
      const per = Math.min(pairs.length, o.orientation === 'landscape' ? 6 : 4);
      const gap = 8; const tw = (W - gap * (per - 1)) / per; const th = 46;
      for (let i = 0; i < pairs.length; i += per) {
        need(th + 8);
        const y = doc.y;
        pairs.slice(i, i + per).forEach(([label, value], j) => {
          const x = L + j * (tw + gap);
          doc.roundedRect(x, y, tw, th, 6).fill(SOFT);
          text(value, { bold: true, size: 15, x: x + 8, y: y + 6, width: tw - 16, o: { lineBreak: false, ellipsis: true } });
          text(label, { size: 7.5, color: MUTED, x: x + 8, y: y + 28, width: tw - 16, o: { lineBreak: false, ellipsis: true } });
        });
        doc.y = y + th + gap; doc.x = L;
      }
    };

    const rankBars = (rows) => {
      const cols = Object.keys(rows[0]);
      const data = rows.slice(0, 12).map((r) => ({ label: String(r[cols[0]]), value: Number(r[cols[1]]) || 0 }));
      const max = Math.max(1, ...data.map((d) => d.value));
      const lw = Math.min(170, W * 0.32); const bw = W - lw - 40; const rh = 15;
      for (const d of data) {
        need(rh + 2);
        const y = doc.y;
        text(d.label, { size: 8.5, width: lw - 8, y: y + 2, o: { height: 10, ellipsis: true } });
        const w = Math.max(d.value ? 2 : 0, (d.value / max) * bw);
        if (w) doc.roundedRect(L + lw, y + 2, w, rh - 5, 2).fill(PALETTE[0]);
        text(fmt(d.value), { size: 8.5, x: L + lw + w + 5, y: y + 2, width: 40, o: { lineBreak: false } });
        doc.y = y + rh; doc.x = L;
      }
      doc.moveDown(0.4);
    };

    const stacked = (s) => {
      const r = s.res;
      const series = (r.series || []).filter((x) => r.data.some((d) => d[x.key]));
      const data = r.data.filter((d) => series.some((x) => d[x.key]));
      if (!series.length || !data.length) return false;
      const label = (d) => (d.period ? d.period : d.label);
      const lw = Math.min(150, W * 0.28); const bw = W - lw - 40; const rh = 14;
      const max = Math.max(1, ...data.map((d) => series.reduce((a, x) => a + (d[x.key] || 0), 0)));
      need(18);
      let lx = L; const ly = doc.y;
      series.forEach((x, i) => {
        doc.rect(lx, ly + 2, 8, 8).fill(PALETTE[i % PALETTE.length]);
        const tw = doc.font('Helvetica').fontSize(8).widthOfString(x.label);
        text(x.label, { size: 8, x: lx + 11, y: ly + 1, width: tw + 4, o: { lineBreak: false } });
        lx += tw + 24;
      });
      doc.y = ly + 16; doc.x = L;
      for (const d of data.slice(0, 30)) {
        need(rh + 2);
        const y = doc.y;
        text(String(label(d)), { size: 8, width: lw - 8, y: y + 2, o: { height: 10, ellipsis: true } });
        let x = L + lw; let total = 0;
        series.forEach((sr, i) => {
          const v = d[sr.key] || 0; total += v;
          const w = (v / max) * bw;
          if (w > 0) { doc.rect(x, y + 2, w, rh - 5).fill(PALETTE[i % PALETTE.length]); x += w; }
        });
        text(fmt(total), { size: 8, x: x + 5, y: y + 2, width: 40, o: { lineBreak: false } });
        doc.y = y + rh; doc.x = L;
      }
      doc.moveDown(0.4);
      return true;
    };

    const forest = (data) => {
      const lo = Math.min(...data.map((d) => d.low)); const hi = Math.max(...data.map((d) => d.high));
      const TICKS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
      const a = Math.log10(Math.min(lo, 1) / 1.3); const b = Math.log10(Math.max(hi, 1) * 1.3);
      const lw = Math.min(170, W * 0.3); const vw = 120; const pw = W - lw - vw; const rh = 16;
      const X = (v) => L + lw + ((Math.log10(v) - a) / (b - a)) * pw;
      need(rh * Math.min(data.length, 8) + 30);
      const top = doc.y;
      const rows = data.slice(0, 40);
      rows.forEach((d, i) => {
        if (doc.y + rh > bottom()) { doc.addPage(); }
        const y = doc.y;
        text(d.label, { size: 8, width: lw - 8, y: y + 3, o: { height: 10, ellipsis: true } });
        const c = d.reproduced === 'mismatch' ? '#c4382b' : PALETTE[0];
        doc.moveTo(X(d.low), y + rh / 2).lineTo(X(d.high), y + rh / 2).lineWidth(1.2).strokeColor(c).stroke();
        doc.rect(X(d.ror) - 3, y + rh / 2 - 3, 6, 6).fill(c);
        text(`${fmt(d.ror)} (${fmt(d.low)}–${fmt(d.high)})${d.evans ? ' *' : ''}`, { size: 8, x: L + lw + pw + 8, y: y + 3, width: vw - 8, o: { lineBreak: false } });
        doc.y = y + rh; doc.x = L;
        if (i === rows.length - 1) {
          const yTop = Math.max(top, doc.page.margins.top);
          doc.moveTo(X(1), yTop).lineTo(X(1), doc.y).dash(2, { space: 2 }).lineWidth(0.6).strokeColor(MUTED).stroke().undash();
        }
      });
      const ay = doc.y + 2;
      doc.moveTo(L + lw, ay).lineTo(L + lw + pw, ay).lineWidth(0.5).strokeColor(RULE).stroke();
      for (const t of TICKS.filter((t) => Math.log10(t) >= a && Math.log10(t) <= b)) {
        doc.moveTo(X(t), ay).lineTo(X(t), ay + 3).strokeColor(MUTED).stroke();
        text(String(t), { size: 7, color: MUTED, x: X(t) - 15, y: ay + 4, width: 30, o: { align: 'center', lineBreak: false } });
      }
      doc.y = ay + 16; doc.x = L;
      text('Reporting odds ratio, log scale. The dashed line marks 1 (no disproportion). * meets the Evans screening criteria. Red marks a ratio the independent re-calculation did not reproduce.', { size: 7.5, color: MUTED });
      if (data.length > rows.length) text(`The first ${rows.length} of ${data.length} investigations are drawn; the table lists all of them.`, { size: 7.5, color: MUTED });
      doc.moveDown(0.5);
    };

    const table = (rows) => {
      const cols = Object.keys(rows[0]);
      const numeric = cols.map((c) => rows.every((r) => r[c] == null || typeof r[c] === 'number'));
      const sample = rows.slice(0, 80);
      const wordW = (t, bold) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8); return Math.max(0, ...String(t).split(/\s+/).map((x) => doc.widthOfString(x))); };
      const fullW = (t, bold) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8); return doc.widthOfString(String(t)); };
      const minW = cols.map((c) => Math.min(130, Math.max(wordW(c, true), ...sample.map((r) => wordW(fmt(r[c])))) + 10));
      const natW = cols.map((c, i) => Math.max(minW[i], Math.min(240, Math.max(fullW(c, true), ...sample.map((r) => fullW(fmt(r[c])))) + 10)));
      const sumMin = minW.reduce((x, y) => x + y, 0); const sumNat = natW.reduce((x, y) => x + y, 0);
      const widths = sumNat <= W ? natW.map((n) => (n / sumNat) * W)
        : sumMin >= W ? minW.map((n) => (n / sumMin) * W)
          : minW.map((m, i) => m + ((natW[i] - m) / (sumNat - sumMin)) * (W - sumMin));
      const rowH = (vals, bold) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
        return Math.max(...vals.map((v, i) => doc.heightOfString(v, { width: widths[i] - 8 }))) + 6;
      };
      const drawRow = (vals, opt = {}) => {
        const h = rowH(vals, opt.bold);
        if (doc.y + h > bottom()) { doc.addPage(); if (!opt.head) drawRow(cols, { bold: true, head: true }); }
        const y = doc.y;
        if (opt.head) doc.rect(L, y, W, h).fill('#ffe228');
        else if (opt.zebra) doc.rect(L, y, W, h).fill(SOFT);
        let x = L;
        vals.forEach((v, i) => {
          doc.font(opt.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor(INK)
            .text(v, x + 4, y + 3, { width: widths[i] - 8, align: numeric[i] ? 'right' : 'left' });
          x += widths[i];
        });
        doc.y = y + h; doc.x = L;
      };
      need(40);
      drawRow(cols, { bold: true, head: true });
      rows.forEach((r, i) => drawRow(cols.map((c) => fmt(r[c])), { zebra: i % 2 === 1 }));
      doc.moveDown(0.6);
    };

    secs.forEach((s, i) => {
      need(70);
      text(`${i + 1}. ${s.title}`, { bold: true, size: 12.5 });
      if (o.descriptions) { doc.moveDown(0.15); text(s.description, { size: 8.5, color: MUTED }); }
      doc.moveDown(0.4);
      if (s.status !== 'ok') { text(s.message, { size: 9, italic: true, color: MUTED }); doc.moveDown(0.8); return; }
      let drew = false;
      if (o.charts) {
        const t = tilesFor(s);
        if (t) { tiles(t); drew = s.id === 'kpis'; }
        if (s.id === 'signal_strength' && s.res.data?.length) { forest(s.res.data); drew = true; }
        else if (RANK.has(s.id)) { rankBars(s.rows); drew = true; }
        else if (STACKED.has(s.id)) drew = stacked(s) || drew;
      }
      if (o.tables || !drew) table(s.rows);
      if (o.notes && METHOD_NOTES[s.id]) { need(30); text(`How calculated: ${METHOD_NOTES[s.id]}`, { size: 7.5, color: MUTED }); doc.moveDown(0.3); }
      doc.moveDown(0.8);
    });

    need(40);
    doc.moveTo(L, doc.y).lineTo(L + W, doc.y).lineWidth(0.6).strokeColor(RULE).stroke();
    doc.moveDown(0.5);
    text(CAVEAT, { size: 8, italic: true, color: MUTED });

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const y = doc.page.height - 32;
      doc.page.margins.bottom = 0; // writing inside the margin must not add a page
      doc.font('Helvetica').fontSize(7).fillColor(MUTED)
        .text(`${name} · ${report.filters.from} to ${report.filters.to} · prepared for ${meta.userName} · page ${i + 1} of ${range.count}`, L, y, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

const TYPES = {
  pdf: ['application/pdf', 'pdf'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  csv: ['text/csv; charset=utf-8', 'csv'],
  json: ['application/json', 'json'],
};

/** Render a computed report in the chosen format with the chosen options. */
export async function renderReport({ format, name, meta, report, widgets, options }) {
  const secs = sections(report, widgets);
  const fn = { pdf, xlsx, csv, json }[format] || csv;
  const buffer = await fn(name, meta, report, secs, options);
  const [contentType, ext] = TYPES[format] || TYPES.csv;
  return { buffer, contentType, ext, sections: secs.map((s) => ({ id: s.id, status: s.status })) };
}

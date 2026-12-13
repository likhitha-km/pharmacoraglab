import { Router } from 'express';
import { z } from 'zod';
import { one, many } from '../db/index.js';
import { parse, notFound, forbidden, badRequest, fileSha256 } from '../lib/util.js';
import { requireOrg, requirePerm } from '../auth/session.js';
import { has } from '../permissions/index.js';
import { audit } from '../services/audit.js';
import { catalogFor, runReport, WIDGETS } from '../reports/insights.js';
import { renderReport, normaliseOptions, REPORT_FORMATS } from '../reports/download.js';

const r = Router();
r.use(requireOrg);

const WIDGET_IDS = WIDGETS.map((w) => w.id);
const Filters = z.object({
  period: z.union([z.number().int().min(1).max(3650), z.literal('custom')]).optional(),
  from: z.string().max(10).optional(), to: z.string().max(10).optional(),
  owner: z.string().max(40).optional(), teamId: z.string().max(40).nullable().optional(),
  priority: z.array(z.string().max(20)).max(4).optional(), status: z.array(z.string().max(30)).max(6).optional(),
  medicine: z.string().max(80).optional(), includeArchived: z.boolean().optional(),
}).partial();
const Definition = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().nullable(),
  widgets: z.array(z.enum(WIDGET_IDS)).min(1).max(20),
  filters: Filters.default({}),
  shared: z.boolean().default(false),
});

r.get('/catalog', (req, res) => res.json(catalogFor(req.ctx)));

r.post('/run', async (req, res) => {
  const b = parse(z.object({ widgets: z.array(z.string().max(40)).max(20), filters: Filters.default({}) }), req.body);
  res.json(await runReport(req.ctx, b.widgets, b.filters));
});

const shape = (row, ctx) => ({ id: row.id, name: row.name, description: row.description, widgets: row.widgets, filters: row.filters, shared: row.shared,
  ownerName: row.owner_name, mine: row.owner_id === ctx.user.id, updatedAt: row.updated_at,
  canEdit: row.owner_id === ctx.user.id, canDelete: row.owner_id === ctx.user.id || (row.shared && has(ctx, 'org.settings')) });

r.get('/saved', async (req, res) => {
  const rows = await many(`SELECT d.*, u.name AS owner_name FROM report_definitions d JOIN users u ON u.id = d.owner_id
    WHERE d.org_id = $1 AND (d.owner_id = $2 OR d.shared) ORDER BY d.updated_at DESC LIMIT 100`, [req.ctx.orgId, req.ctx.user.id]);
  res.json(rows.map((row) => shape(row, req.ctx)));
});

async function loadDefinition(ctx, id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound('Report not found.');
  const row = await one(`SELECT d.*, u.name AS owner_name FROM report_definitions d JOIN users u ON u.id = d.owner_id
    WHERE d.id = $1 AND d.org_id = $2 AND (d.owner_id = $3 OR d.shared)`, [id, ctx.orgId, ctx.user.id]);
  if (!row) throw notFound('Report not found.');
  return row;
}

r.post('/saved', async (req, res) => {
  const b = parse(Definition, req.body);
  const row = await one(`INSERT INTO report_definitions (org_id, owner_id, name, description, widgets, filters, shared) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [req.ctx.orgId, req.ctx.user.id, b.name, b.description || null, JSON.stringify(b.widgets), JSON.stringify(b.filters), b.shared]);
  await audit(req.ctx, 'report.saved', { objectType: 'report', objectId: row.id, summary: `Report "${b.name}" saved${b.shared ? ' and shared with the organisation' : ''}`, details: { widgets: b.widgets, shared: b.shared } });
  res.status(201).json(shape({ ...row, owner_name: req.ctx.user.name }, req.ctx));
});

r.patch('/saved/:id', async (req, res) => {
  const row = await loadDefinition(req.ctx, req.params.id);
  if (row.owner_id !== req.ctx.user.id) throw forbidden('Only the person who saved this report can change it. Save a copy instead.');
  const b = parse(Definition, req.body);
  const upd = await one(`UPDATE report_definitions SET name=$2, description=$3, widgets=$4, filters=$5, shared=$6, updated_at=now() WHERE id=$1 RETURNING *`,
    [row.id, b.name, b.description || null, JSON.stringify(b.widgets), JSON.stringify(b.filters), b.shared]);
  await audit(req.ctx, 'report.updated', { objectType: 'report', objectId: row.id, summary: `Report "${b.name}" updated${b.shared !== row.shared ? (b.shared ? ' and shared' : ' and made private') : ''}`, details: { widgets: b.widgets, shared: b.shared } });
  res.json(shape({ ...upd, owner_name: row.owner_name }, req.ctx));
});

r.delete('/saved/:id', async (req, res) => {
  const row = await loadDefinition(req.ctx, req.params.id);
  if (!shape(row, req.ctx).canDelete) throw forbidden('Only the person who saved this report, or an organisation admin for shared reports, can delete it.');
  await one('DELETE FROM report_definitions WHERE id=$1 RETURNING id', [row.id]);
  await audit(req.ctx, 'report.deleted', { objectType: 'report', objectId: row.id, summary: `Report "${row.name}" deleted` });
  res.json({ ok: true });
});

/**
 * Download a report as PDF, Excel, CSV or JSON, with the sections and options the person
 * chose. Computed within the downloader's own permissions, subject to the organisation's
 * download policy, and logged with a fingerprint of the file.
 */
r.get('/export', requirePerm('report.export'), async (req, res) => {
  const policy = req.ctx.membership?.org_settings?.exportPolicy || 'permitted';
  if (policy === 'disabled') throw forbidden('Downloads are turned off for this organisation.');
  const widgets = [...new Set(String(req.query.widgets || '').split(',').filter((id) => WIDGET_IDS.includes(id)))].slice(0, 20);
  if (!widgets.length) throw badRequest('Choose at least one section to download.');
  const format = REPORT_FORMATS.includes(req.query.format) ? req.query.format : 'csv';
  const options = normaliseOptions(req.query.include, req.query.orientation);
  let filters = {};
  try { filters = JSON.parse(String(req.query.filters || '{}')); } catch { /* defaults */ }
  const f = parse(Filters, filters);
  const name = String(req.query.name || 'PharmacoRAG report').replace(/[^\w .()-]/g, '').trim().slice(0, 80) || 'PharmacoRAG report';
  const report = await runReport(req.ctx, widgets, f);
  const meta = { userName: req.ctx.user.name, roleName: req.ctx.membership?.role_name, orgName: req.ctx.membership?.org_name, generatedAt: report.generatedAt };
  const file = await renderReport({ format, name, meta, report, widgets, options });
  const nf = report.filters;
  const fileName = `${name.replace(/\s+/g, '_')}_${nf.from}_${nf.to}.${file.ext}`;
  const hash = fileSha256(file.buffer);
  await audit(req.ctx, 'report.export', { objectType: 'report', summary: `Report "${name}" downloaded as ${format.toUpperCase()} (${nf.from} to ${nf.to}, ${widgets.length} section${widgets.length === 1 ? '' : 's'})`,
    details: { format, fileName, sha256: hash, widgets, options, locked: file.sections.filter((x) => x.status === 'locked').map((x) => x.id), filters: nf } });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('X-Content-SHA256', hash);
  res.send(file.buffer);
});

export default r;

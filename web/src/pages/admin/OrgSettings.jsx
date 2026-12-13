import React, { useEffect, useState } from 'react';
import { Archive, Download, EyeOff, IdCard, RefreshCw } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useLoad, Card, Loading, Button, Field, useAction } from '../../components/ui.jsx';
import RevealHeading from '../../components/motion/RevealHeading.jsx';

export default function OrgSettings() {
  const { refresh } = useAuth();
  const { data, loading, reload } = useLoad('/org');
  const [f, setF] = useState(null);
  const [run, busy] = useAction();
  useEffect(() => { if (data) setF({ name: data.name, industry: data.industry || '', size: data.size || '', region: data.region || '', ...data.settings }); }, [data]);
  if (loading || !f) return <div className="content"><Loading /></div>;
  const save = () => run(async () => {
    await api.patch('/org', { name: f.name, industry: f.industry || null, size: f.size || null, region: f.region || null,
      settings: { retentionDays: Number(f.retentionDays) || 0, exportPolicy: f.exportPolicy, auditorsCanExport: !!f.auditorsCanExport, watchDefaultDays: Number(f.watchDefaultDays) || 7 } });
    await reload(); await refresh();
  }, 'Settings saved');
  return (
    <div className="content" style={{ maxWidth: 820 }}>
      <div className="page-head"><div><RevealHeading as="h1" text="Organisation settings" /><p data-reveal="fade" style={{ '--d': '220ms' }}>Changes are recorded in the activity log.</p></div><Button variant="primary" busy={busy} onClick={save}>Save changes</Button></div>
      <div className="stack stack-lg">
        <Card icon={IdCard} title="Profile">
          <div className="grid grid-2">
            <Field label="Name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Type"><input className="input" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} /></Field>
            <Field label="Size"><input className="input" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} /></Field>
            <Field label="Region"><input className="input" value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} /></Field>
          </div>
        </Card>
        <Card icon={Download} title="Downloads">
          <Field label="Who may download briefs and records" hint="Downloads are always recorded with a fingerprint of the file.">
            <select className="select" value={f.exportPolicy} onChange={(e) => setF({ ...f, exportPolicy: e.target.value })}>
              <option value="permitted">Anyone their role allows</option><option value="approved_only">Only after approval</option><option value="disabled">Nobody</option>
            </select>
          </Field>
          <label className="checkbox" style={{ marginTop: 12 }}><input type="checkbox" checked={!!f.auditorsCanExport} onChange={(e) => setF({ ...f, auditorsCanExport: e.target.checked })} />Auditors may download briefs, records and reports</label>
          <p className="tiny muted" style={{ marginTop: 6 }}>"Nobody" also turns off report downloads. Every download is recorded with a SHA-256 fingerprint of the file, which matches <code>shasum -a 256</code>.</p>
        </Card>
        <Card icon={Archive} title="Data retention">
          <Field label="Delete archived case datasets and old notifications after (days)" hint="0 keeps everything. Investigations, briefs and the activity log are always kept.">
            <input className="input" type="number" min="0" max="3650" value={f.retentionDays} onChange={(e) => setF({ ...f, retentionDays: e.target.value })} style={{ maxWidth: 160 }} />
          </Field>
        </Card>
        <Card icon={RefreshCw} title="Automatic re-checks">
          <Field label="Default interval for watched questions (days)"><input className="input" type="number" min="1" max="90" value={f.watchDefaultDays} onChange={(e) => setF({ ...f, watchDefaultDays: e.target.value })} style={{ maxWidth: 160 }} /></Field>
        </Card>
        <Card icon={EyeOff} title="Privacy">
          <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
            <li>Personal details (names, phone numbers, ID numbers, emails) are hidden automatically in questions, uploads and comments.</li>
            <li>Case numbers are replaced by private codes; case descriptions are stored encrypted, and every viewing is logged.</li>
            <li>Only de-identified, public or summarised information is used when briefs are written.</li>
            <li>Your data is never visible to other organisations, and searches are limited to your organisation before results are ranked.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

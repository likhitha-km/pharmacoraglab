import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, AlertTriangle, Info, CheckCircle2, AlertOctagon, Inbox } from 'lucide-react';
import { api } from '../api.js';

// ─── Data loading hook ──────────────────────────────────────────────────────
export function useLoad(path, deps = []) {
  const [state, set] = useState({ data: null, error: null, loading: !!path });
  const reload = useCallback(async () => {
    if (!path) return;
    set((s) => ({ ...s, loading: true }));
    try { set({ data: await api.get(path), error: null, loading: false }); } catch (e) { set({ data: null, error: e, loading: false }); }
  }, [path]);
  useEffect(() => { reload(); }, [reload, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload, setData: (d) => set((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

// ─── Toasts ─────────────────────────────────────────────────────────────────
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, kind = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setItems((x) => [...x, { id, message, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), kind === 'error' ? 6500 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>{t.kind === 'error' ? <AlertOctagon size={16} /> : <CheckCircle2 size={16} />}<span>{t.message}</span></div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Run an action with busy state and toast on error. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, success) => {
    setBusy(true);
    try { const r = await fn(); if (success) toast(success); return r; } catch (e) { toast(e.message, 'error'); return undefined; } finally { setBusy(false); }
  }, [toast]);
  return [run, busy];
}

// ─── Primitives ─────────────────────────────────────────────────────────────
export function Button({ variant, size, icon: Icon, children, busy, className = '', ...p }) {
  const cls = ['btn', variant && `btn-${variant}`, size && `btn-${size}`, !children && 'btn-icon', className].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} disabled={busy || p.disabled} {...p}>
      {busy ? <span className="spinner" /> : Icon ? <Icon size={size === 'sm' ? 14 : 16} /> : null}
      {children}
    </button>
  );
}

export function Badge({ tone, children, title }) {
  return <span className={`badge ${tone || ''}`} title={title}>{children}</span>;
}

export function Card({ title, icon: Icon, actions, children, pad = true, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && <div className="card-head"><h3>{Icon && <span className="card-icon" aria-hidden="true"><Icon size={16} strokeWidth={2.2} /></span>}{title}</h3><div className="row">{actions}</div></div>}
      <div className={pad ? 'card-body' : ''}>{children}</div>
    </section>
  );
}

export function Alert({ tone = 'info', title, children, action }) {
  const Icon = { info: Info, warn: AlertTriangle, danger: AlertOctagon, ok: CheckCircle2 }[tone] || Info;
  return (
    <div className={`alert ${tone}`} role={tone === 'danger' ? 'alert' : undefined}>
      <Icon size={16} />
      <div style={{ flex: 1 }}>{title && <div style={{ fontWeight: 600, marginBottom: 2 }}>{title}</div>}{children}</div>
      {action}
    </div>
  );
}

const ART = `${import.meta.env.BASE_URL}img/art/`;

/** An illustration (generated locally with an open image model) in a rounded cream frame. Decorative. */
export function Art({ name, eager = false, className = '' }) {
  return (
    <figure className={`art${className ? ` ${className}` : ''}`} aria-hidden="true">
      <img src={`${ART}${name}.svg`} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" />
    </figure>
  );
}

export function Empty({ icon: Icon = Inbox, title, children, action, art }) {
  return (
    <div className={`empty${art ? ' empty-art' : ''}`}>
      {art ? <Art name={art} /> : <Icon size={36} />}
      {title && <h3>{title}</h3>}
      {children && <div className="small" style={{ maxWidth: 460, margin: '0 auto' }}>{children}</div>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

export function Skeleton({ h = 14, w = '100%', style }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} />;
}

export function Loading({ lines = 4 }) {
  return <div className="stack" aria-busy="true">{Array.from({ length: lines }).map((_, i) => <Skeleton key={i} h={i === 0 ? 22 : 14} w={i === 0 ? '40%' : `${90 - i * 8}%`} />)}</div>;
}

export function ErrorState({ error, onRetry }) {
  return <Alert tone="danger" title="This could not be loaded" action={onRetry && <Button size="sm" onClick={onRetry}>Try again</Button>}>{error?.message}</Alert>;
}

/** Close with a short exit animation (skipped for reduced motion). */
function useAnimatedClose(onClose, ms = 190) {
  const [closing, setClosing] = useState(false);
  const latest = useRef(onClose);
  latest.current = onClose;
  const close = useCallback(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { latest.current?.(); return; }
    setClosing(true);
    setTimeout(() => latest.current?.(), ms);
  }, [ms]);
  return [closing, close];
}

export function Modal({ title, onClose, children, footer, size }) {
  const ref = useRef(null);
  const [closing, close] = useAnimatedClose(onClose);
  useEffect(() => { ref.current?.querySelector('input, textarea, select, button')?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);
  return (
    <div className={`overlay ${closing ? 'is-closing' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className={`modal ${size || ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-head"><h2>{title}</h2><Button variant="ghost" icon={X} onClick={close} aria-label="Close" /></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ title, subtitle, onClose, children, actions }) {
  const [closing, close] = useAnimatedClose(onClose, 180);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);
  const contentKey = typeof title === 'string' ? title : '';
  return (
    <aside className={`drawer ${closing ? 'is-closing' : ''}`} role="dialog" aria-label={typeof title === 'string' ? title : 'Details'}>
      <div className="drawer-head" key={`h-${contentKey}`}>
        <div style={{ minWidth: 0 }} className="drawer-title">{subtitle && <div className="small muted" style={{ marginBottom: 4 }}>{subtitle}</div>}<h2 style={{ fontSize: 16 }}>{title}</h2></div>
        <div className="row">{actions}<Button variant="ghost" icon={X} onClick={close} aria-label="Close" /></div>
      </div>
      {/* Re-keyed per source so switching sources replays the content entrance. */}
      <div className="drawer-body"><div className="drawer-content" key={contentKey}>{children}</div></div>
    </aside>
  );
}

export function Confirm({ title, children, confirmLabel = 'Confirm', tone, onConfirm, onClose, needReason, reasonLabel = 'Reason' }) {
  const [reason, setReason] = useState('');
  const [run, busy] = useAction();
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant={tone === 'danger' ? 'danger' : 'primary'} busy={busy} disabled={needReason && reason.trim().length < 3}
        onClick={() => run(async () => { await onConfirm(reason.trim()); onClose(); })}>{confirmLabel}</Button>
    </>}>
      <div className="stack">
        {children}
        {needReason && <Field label={reasonLabel}><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

export function Field({ label, hint, children, error }) {
  return (
    <div className="field">
      {label && <label>{label}</label>}
      {children}
      {hint && <span className="hint">{hint}</span>}
      {error && <span className="hint" style={{ color: 'var(--danger)' }}>{error}</span>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  const ref = useRef(null);
  const [ind, setInd] = useState(null);
  const [animated, setAnimated] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    const measure = () => {
      const el = box.querySelector('.tab.active');
      if (!el) { setInd(null); return; }
      setInd({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    const t = requestAnimationFrame(() => setAnimated(true));
    return () => { ro.disconnect(); cancelAnimationFrame(t); };
  }, [value, tabs.length]);
  return (
    <div className={`tabs ${ind ? 'has-indicator' : ''} ${animated ? 'is-animated' : ''}`} role="tablist" ref={ref}>
      {ind && <span className="tab-indicator" aria-hidden="true" style={{ width: ind.w, height: ind.h, transform: `translate3d(${ind.x}px, ${ind.y}px, 0)` }} />}
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} className={`tab ${value === t.key ? 'active' : ''}`} onClick={() => onChange(t.key)}>
          {t.icon && <t.icon size={15} />}{t.label}{t.count != null && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Dropdown({ trigger, children, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && <div className="menu" style={align === 'left' ? { left: 0, right: 'auto' } : undefined} onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

export function Avatar({ name }) {
  const initials = String(name || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  return <span className="avatar" aria-hidden="true">{initials}</span>;
}

// ─── Formatting ─────────────────────────────────────────────────────────────
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export function timeAgo(d) {
  if (!d) return '';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return fmtDate(d);
}
export const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));

export const STATUS = {
  draft: { label: 'Draft', tone: 'outline' },
  in_progress: { label: 'In progress', tone: 'accent' },
  pending_review: { label: 'Pending review', tone: 'warn' },
  changes_requested: { label: 'Changes requested', tone: 'contra' },
  reviewed: { label: 'Reviewed', tone: 'ok' },
  archived: { label: 'Archived', tone: '' },
};
export const PRIORITY = { low: { label: 'Low', tone: '' }, normal: { label: 'Normal', tone: 'outline' }, high: { label: 'High', tone: 'warn' }, urgent: { label: 'Urgent', tone: 'danger' } };
export const RUN_STATE = { idle: null, running: 'Running', completed: null, partial: 'Some sources missing', failed: 'Last run failed', cancelled: 'Last run stopped' };

export function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, tone: '' };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function PriorityBadge({ priority }) {
  const p = PRIORITY[priority];
  if (!p || priority === 'normal') return null;
  return <Badge tone={p.tone}>{p.label} priority</Badge>;
}
export function AttentionBadge({ attention }) {
  if (!attention?.level || attention.level === 'low') return null;
  return <Badge tone={attention.level === 'high' ? 'danger' : 'warn'} title={(attention.reasons || []).join('\n')}><span className="dot" />{attention.level === 'high' ? 'Needs attention' : 'Worth a look'}</Badge>;
}

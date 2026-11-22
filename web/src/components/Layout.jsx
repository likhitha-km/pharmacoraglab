import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Logo from './Logo.jsx';
import {
  LayoutDashboard, FolderSearch, PlusCircle, ClipboardCheck, Library, Eye, Database, Settings, Users, ShieldCheck,
  Bell, Search, Menu, X, Moon, Sun, LogOut, ChevronDown, Building2, Activity, ScrollText, Globe2, UserCog, BookOpen, Pill,
} from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import { Dropdown, Avatar, timeAgo } from './ui.jsx';
import SceneBackdrop from './motion/SceneBackdrop.jsx';
import ReadingProgress from './motion/ReadingProgress.jsx';
import Assistant from './Assistant.jsx';

/** Lets a page (e.g. Home chapters) choose the background scene while it is shown. */
export const SceneContext = React.createContext(() => {});

function useTheme() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('prag-theme') || ''; } catch { return ''; } });
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
    try { if (theme) localStorage.setItem('prag-theme', theme); else localStorage.removeItem('prag-theme'); } catch { /* ignore */ }
  }, [theme]);
  const dark = theme ? theme === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return [dark, () => setTheme(dark ? 'light' : 'dark')];
}

export function Brand() {
  return (
    <Link to="/" className="navbar-brand" aria-label="PharmacoRAG home">
      <Logo height={40} />
    </Link>
  );
}

/** Search window (⌘K): investigations, evidence, library and medicine profiles. */
function SearchPalette({ onClose }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [history, setHistory] = useState([]);
  const nav = useNavigate();
  const box = useRef(null);
  useEffect(() => { box.current?.focus(); api.get('/search/history').then(setHistory).catch(() => {}); }, []);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return; }
    const t = setTimeout(() => api.get(`/search?q=${encodeURIComponent(q)}`).then(setRes).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [q]);
  const go = (to) => {
    if (q.trim().length > 1) api.post('/search/history', { query: q.trim() }).catch(() => {});
    onClose(); nav(to);
  };
  const link = (to, children, key) => <a key={key} href={to} onClick={(e) => { e.preventDefault(); go(to); }}>{children}</a>;
  const total = res ? res.investigations.length + res.evidence.length + res.documents.length : 0;
  return (
    <div className="palette" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true" aria-label="Search">
      <div className="palette-box">
        <div className="ask-bar">
          <Search size={18} />
          <input ref={box} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search investigations, evidence or a medicine…"
            onKeyDown={(e) => { if (e.key === 'Enter' && q.trim().length > 1) go(`/medicines/${encodeURIComponent(q.trim())}`); }} />
        </div>
        <div className="search-results">
          {!res && <div className="small muted" style={{ padding: 10 }}>Type at least two letters. Press <span className="kbd">Enter</span> to open a medicine profile.</div>}
          {!res && q.trim().length < 2 && history.length > 0 && <>
            <div className="group spread"><span>Recent searches</span><button className="link-btn" onClick={() => api.del('/search/history').then(() => setHistory([]))}>Clear</button></div>
            {history.map((h) => <a key={h.query} href="#" onClick={(e) => { e.preventDefault(); setQ(h.query); box.current?.focus(); }}>{h.query}</a>)}
          </>}
          {res?.investigations.length > 0 && <div className="group">Investigations</div>}
          {res?.investigations.map((i) => link(`/investigations/${i.id}`, <><b>{i.ref}</b> · {i.title}<div className="tiny muted">{i.scope}</div></>, i.id))}
          {res?.evidence.length > 0 && <div className="group">Evidence in investigations</div>}
          {res?.evidence.map((e) => link(`/investigations/${e.investigation_id}?tab=evidence&ref=${e.ref}`, <>{e.title}<div className="tiny muted">{e.inv_ref} · {e.ref}</div></>, `${e.investigation_id}${e.ref}`))}
          {res?.documents.length > 0 && <div className="group">Evidence library</div>}
          {res?.documents.map((d) => link(`/library?doc=${d.id}`, <>{d.title}<div className="tiny muted">{d.source_name}</div></>, d.id))}
          {res && <><div className="group">Medicine</div>{link(`/medicines/${encodeURIComponent(q.trim())}`, <>Open the safety profile for “{q.trim()}”</>, 'med')}</>}
          {res && total === 0 && <div className="small muted" style={{ padding: 10 }}>No matching investigations or documents.</div>}
        </div>
      </div>
    </div>
  );
}

function Notifications() {
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState(null);
  const nav = useNavigate();
  useEffect(() => {
    let alive = true;
    const tick = () => api.get('/notifications/unread').then((d) => alive && setUnread(d.unread)).catch(() => {});
    tick();
    const t = setInterval(tick, 30000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const load = () => api.get('/notifications').then((d) => { setItems(d.items); setUnread(d.unread); }).catch(() => {});
  return (
    <Dropdown trigger={({ toggle }) => (
      <button className="btn btn-ghost btn-icon" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} onClick={() => { toggle(); load(); }} style={{ position: 'relative' }}>
        <Bell size={18} />{unread > 0 && <span style={{ position: 'absolute', top: 5, right: 5, minWidth: 16, height: 16, borderRadius: 8, background: 'var(--error-line)', color: '#fff', fontSize: 10, fontWeight: 700, display: 'grid', placeItems: 'center', padding: '0 4px' }}>{unread > 9 ? '9+' : unread}</span>}
      </button>
    )}>
      <div style={{ width: 340, maxHeight: 420, overflow: 'auto' }}>
        <div className="spread" style={{ padding: '4px 8px 8px' }}><b>Notifications</b>
          {unread > 0 && <button className="btn btn-sm btn-ghost" style={{ width: 'auto' }} onClick={(e) => { e.stopPropagation(); api.post('/notifications/read').then(load); }}>Mark all read</button>}</div>
        {!items && <div className="small muted" style={{ padding: 8 }}>Loading…</div>}
        {items?.length === 0 && <div className="small muted" style={{ padding: 8 }}>You are all caught up.</div>}
        {items?.slice(0, 12).map((n) => (
          <button key={n.id} onClick={() => { api.post('/notifications/read', { ids: [n.id] }); if (n.link) nav(n.link); }} style={{ alignItems: 'flex-start', opacity: n.read_at ? 0.65 : 1 }}>
            <span className="dot" style={{ color: n.read_at ? 'transparent' : 'var(--accent)', marginTop: 7 }} />
            <span><span style={{ fontWeight: 600 }}>{n.title}</span>{n.body && <span className="small muted" style={{ display: 'block' }}>{n.body}</span>}<span className="tiny muted">{timeAgo(n.created_at)}</span></span>
          </button>
        ))}
        <div className="sep" />
        <Link to="/notifications">See all notifications</Link>
      </div>
    </Dropdown>
  );
}

function NavMenu({ label, icon: Icon, items, active }) {
  return (
    <Dropdown align="left" trigger={({ toggle }) => (
      <button className={`nav-link ${active ? 'active' : ''}`} onClick={toggle} aria-label={label} title={label}><Icon size={16} /><span className="nav-menu-label">{label}</span><ChevronDown size={14} /></button>
    )}>
      {items.map(({ to, icon: I, label: l }) => <Link key={to} to={to}><I size={15} />{l}</Link>)}
    </Dropdown>
  );
}

export default function Layout() {
  const { user, org, me, can, logout, switchOrg } = useAuth();
  const [dark, toggleTheme] = useTheme();
  const [mobile, setMobile] = useState(false);
  const [search, setSearch] = useState(false);
  const [queue, setQueue] = useState(0);
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => setMobile(false), [loc.pathname]);
  useEffect(() => { if (org) api.get('/investigations/review-queue').then((r) => setQueue(r.length)).catch(() => {}); }, [org, loc.pathname]);
  useEffect(() => {
    const k = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  const evidenceItems = [
    { to: '/library', icon: Library, label: 'Evidence library' },
    { to: '/medicines', icon: Pill, label: 'Medicine profiles' },
    ...(can('data.view') ? [{ to: '/data', icon: Database, label: 'Your data' }] : []),
  ];
  const orgItems = [
    ...(can('members.manage') || can('teams.manage') ? [{ to: '/admin/members', icon: Users, label: 'People & teams' }] : []),
    ...(can('roles.manage') ? [{ to: '/admin/roles', icon: ShieldCheck, label: 'Roles & access' }] : []),
    ...(can('audit.view') ? [{ to: '/admin/activity', icon: ScrollText, label: 'Activity log' }] : []),
    ...(can('org.settings') ? [{ to: '/admin/settings', icon: Settings, label: 'Settings' }] : []),
    ...(can('usage.view') ? [{ to: '/admin/usage', icon: Activity, label: 'Usage' }] : []),
    ...(user?.isPlatformAdmin ? [{ to: '/platform', icon: Globe2, label: 'All organisations' }] : []),
  ];
  const inPath = (items) => items.some((i) => loc.pathname.startsWith(i.to));
  const main = [
    { to: '/', icon: LayoutDashboard, label: 'Home' },
    { to: '/investigations', icon: FolderSearch, label: 'Investigations' },
    { to: '/review', icon: ClipboardCheck, label: 'Review', count: queue },
    { to: '/watchlist', icon: Eye, label: 'Watchlist' },
  ];
  // Fit the top bar to any screen width or zoom: step down until nothing overflows.
  // 0 full · 1 hide name · 2 icon-only "New" · 3 icon-only dropdown labels · 4 menu button · 5 logo without wordmark
  const barRef = useRef(null);
  const [fit, setFit] = useState(0);
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return undefined;
    let level = 0;
    const measure = () => {
      level = 0;
      setFitSync(0);
      while (level < 5 && el.scrollWidth > el.clientWidth + 1) { level += 1; setFitSync(level); }
      setFit(level);
    };
    const setFitSync = (l) => { el.dataset.fit = String(l); };
    measure();
    const ro = new ResizeObserver(() => measure());
    ro.observe(document.documentElement);
    document.fonts?.ready?.then(measure);
    return () => ro.disconnect();
  }, [orgItems.length, queue, user?.name]);
  const [sceneOverride, setSceneOverride] = useState(null);
  const p = loc.pathname;
  const scene = /^\/(admin|platform|account|sources|notifications)/.test(p) ? 'shield'
    : /^\/(library|medicines|data)/.test(p) ? 'library'
      : /^\/(investigations|review|watchlist)/.test(p) ? 'research' : 'molecules';
  const navLink = ({ to, icon: Icon, label, count }) => (
    <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon size={16} />{label}{count > 0 && <span className="count">{count}</span>}</NavLink>
  );

  return (
    <div className="app">
      <header className="navbar">
        <div className="navbar-inner" ref={barRef} data-fit={fit}>
          <button className="btn btn-ghost btn-icon mobile-nav" aria-label={mobile ? 'Close menu' : 'Open menu'} aria-expanded={mobile} onClick={() => setMobile((m) => !m)}>{mobile ? <X size={18} /> : <Menu size={18} />}</button>
          <Brand />
          <nav className="navbar-links" aria-label="Main">
            {main.map(navLink)}
            <NavMenu label="Evidence" icon={BookOpen} items={evidenceItems} active={inPath(evidenceItems)} />
            {orgItems.length > 0 && <NavMenu label="Organisation" icon={Building2} items={orgItems} active={inPath(orgItems)} />}
          </nav>
          <div className="navbar-right">
            <button className="btn btn-ghost btn-icon" onClick={() => setSearch(true)} aria-label="Search (Ctrl+K)" title="Search  ⌘K"><Search size={18} /></button>
            {can('investigation.create') && <Link to="/investigations/new" className="btn btn-primary btn-sm" style={{ height: 36 }}><PlusCircle size={15} /><span className="new-btn-label">New investigation</span></Link>}
            <Notifications />
            <button className="btn btn-ghost btn-icon theme-toggle" onClick={toggleTheme} aria-label={dark ? 'Use light theme' : 'Use dark theme'}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <Dropdown trigger={({ toggle }) => (
              <button className="btn btn-ghost" onClick={toggle} style={{ height: 44, padding: '0 6px', gap: 8 }} aria-label="Account menu">
                <Avatar name={user?.name} />
                <span style={{ textAlign: 'left', lineHeight: 1.2, maxWidth: 170 }} className="truncate user-text"><span style={{ display: 'block', fontSize: 13.5 }}>{user?.name}</span><span className="tiny muted" style={{ fontWeight: 500 }}>{org?.role}</span></span>
                <ChevronDown size={14} className="user-chevron" />
              </button>
            )}>
              <div className="tiny muted" style={{ padding: '4px 9px' }}>{org?.name}</div>
              {me?.organisations?.length > 1 && <>
                <div className="sep" />
                <div className="tiny muted" style={{ padding: '4px 9px' }}>Switch organisation</div>
                {me.organisations.map((o) => (
                  <button key={o.id} onClick={() => switchOrg(o.id).then(() => nav('/'))}><Building2 size={15} />{o.name}{o.id === org?.id && <span className="badge accent" style={{ marginLeft: 'auto' }}>Current</span>}</button>
                ))}
              </>}
              <div className="sep" />
              <button onClick={() => nav('/account')}><UserCog size={15} />Your account and security</button>
              <button onClick={() => nav('/sources')}><Globe2 size={15} />Source status</button>
              <button onClick={toggleTheme}>{dark ? <Sun size={15} /> : <Moon size={15} />}{dark ? 'Light theme' : 'Dark theme'}</button>
              <button onClick={() => logout().then(() => nav('/login'))}><LogOut size={15} />Sign out</button>
            </Dropdown>
          </div>
        </div>
        {mobile && fit >= 4 && (
          <nav className="mobile-panel" aria-label="Main">
            {main.map(navLink)}
            <div className="group">Evidence</div>
            {evidenceItems.map(navLink)}
            {orgItems.length > 0 && <><div className="group">Organisation</div>{orgItems.map(navLink)}</>}
          </nav>
        )}
      </header>
      <ReadingProgress />
      <div className={`main scene-${scene}`}>
        <SceneBackdrop scene={sceneOverride || scene} />
        <SceneContext.Provider value={setSceneOverride}><Outlet /></SceneContext.Provider>
      </div>
      <footer className="app-foot">
        <div className="inner">
          <span>PharmacoRAG · Evidence from FDA adverse event reports, US product labels, PubMed, Europe PMC, CDSCO/PvPI actions and your organisation’s data.</span>
          <Link to="/sources">Source status</Link>
        </div>
      </footer>
      {search && <SearchPalette onClose={() => setSearch(false)} />}
      <Assistant />
    </div>
  );
}

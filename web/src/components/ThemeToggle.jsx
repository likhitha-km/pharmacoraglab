import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const KEY = 'prag-theme';
const EVENT = 'prag-theme-change';

function systemDark() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

/** Shared light/dark theme: stored per browser, applied to <html data-theme>, kept in step across every page and tab. */
export function useTheme() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } });
  const [sysDark, setSysDark] = useState(systemDark);

  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
    try { if (theme) localStorage.setItem(KEY, theme); else localStorage.removeItem(KEY); } catch { /* ignore */ }
  }, [theme]);

  useEffect(() => {
    const sync = (e) => setTheme(e.detail ?? (localStorage.getItem(KEY) || ''));
    const onStorage = (e) => { if (e.key === KEY) setTheme(e.newValue || ''); };
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onSys = () => setSysDark(systemDark());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', onStorage);
    mq?.addEventListener?.('change', onSys);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', onStorage); mq?.removeEventListener?.('change', onSys); };
  }, []);

  const dark = theme ? theme === 'dark' : sysDark;
  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    setTheme(next);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
  };
  return [dark, toggle];
}

/** Round icon button that switches between light and dark. */
export default function ThemeToggle({ className = '', size = 18 }) {
  const [dark, toggle] = useTheme();
  return (
    <button type="button" className={`btn btn-ghost btn-icon theme-toggle ${className}`.trim()} onClick={toggle}
      aria-label={dark ? 'Use light theme' : 'Use dark theme'} title={dark ? 'Light theme' : 'Dark theme'}>
      {dark ? <Sun size={size} /> : <Moon size={size} />}
    </button>
  );
}

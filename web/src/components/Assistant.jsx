import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Compass, X, ArrowUp, ArrowRight } from 'lucide-react';
import { api } from '../api.js';

const STARTERS = [
  'What needs my attention?',
  'Where are briefs waiting for review?',
  'How do I send a brief for review?',
  'Find the carbamazepine investigation',
];
const STORE = 'prag-assistant';
const load = () => { try { return JSON.parse(sessionStorage.getItem(STORE) || '[]'); } catch { return []; } };
const save = (m) => { try { sessionStorage.setItem(STORE, JSON.stringify(m.slice(-20))); } catch { /* private mode */ } };

/**
 * Navigation help. Answers "where is…" and "how do I…" with links to pages and investigations
 * this person can open. It explains and navigates; it never changes anything.
 */
export default function Assistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(load);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  const box = useRef(null);
  const list = useRef(null);
  const button = useRef(null);

  useEffect(() => { save(messages); list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages]);
  useEffect(() => { if (open) setTimeout(() => box.current?.focus(), 30); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [open]);

  const send = async (message) => {
    const m = message.trim();
    if (!m || busy) return;
    const history = messages.map((x) => ({ role: x.role, text: x.text })).slice(-6);
    setMessages((prev) => [...prev, { role: 'user', text: m }]);
    setText(''); setBusy(true);
    try {
      const r = await api.post('/assistant', { message: m, page: loc.pathname + loc.search, history });
      setMessages((prev) => [...prev, { role: 'assistant', text: r.reply, links: r.links || [] }]);
    } catch (e) {
      setMessages((prev) => [...prev, { role: 'assistant', text: e.message || 'I could not answer that right now. Please try again.', links: [] }]);
    } finally { setBusy(false); }
  };
  const go = (to) => { nav(to); if (window.matchMedia('(max-width: 640px)').matches) setOpen(false); };

  return (
    <>
      {!open && (
        <button ref={button} className="assistant-fab" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <Compass size={18} /><span>Find your way</span>
        </button>
      )}
      {open && (
        <section className="assistant" role="dialog" aria-label="Navigation help">
          <header className="assistant-head">
            <div><b>Find your way</b><span>Ask where something is or how to do it.</span></div>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setOpen(false); button.current?.focus(); }} aria-label="Close navigation help"><X size={16} /></button>
          </header>
          <div className="assistant-list" ref={list} aria-live="polite">
            {messages.length === 0 && (
              <div className="assistant-intro">
                <p>I can take you to the right page, find an investigation, or explain where to do something. I can’t change anything or give medical advice.</p>
                <div className="assistant-starters">{STARTERS.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}</div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`assistant-msg ${m.role === 'user' ? 'from-person' : 'from-helper'}`}>
                <p>{m.text}</p>
                {m.links?.length > 0 && (
                  <div className="assistant-links">{m.links.map((l) => (
                    <button key={l.to} className="assistant-link" onClick={() => go(l.to)}><span>{l.label}</span><ArrowRight size={14} /></button>
                  ))}</div>
                )}
              </div>
            ))}
            {busy && <div className="assistant-msg from-helper"><p className="assistant-typing" aria-label="Looking that up"><span /><span /><span /></p></div>}
          </div>
          <form className="assistant-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <input ref={box} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Where do I upload case data?" maxLength={500} aria-label="Ask for directions" />
            <button type="submit" className="btn btn-primary btn-icon" disabled={!text.trim() || busy} aria-label="Send"><ArrowUp size={17} /></button>
          </form>
          {messages.length > 0 && <button className="assistant-clear" onClick={() => setMessages([])}>Start over</button>}
        </section>
      )}
    </>
  );
}

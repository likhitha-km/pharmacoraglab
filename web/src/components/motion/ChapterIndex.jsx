import React, { useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from '../../hooks/motion.js';

const go = (e, id) => {
  e.preventDefault();
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  // Move keyboard focus to the chapter without a second jump.
  el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
};

/**
 * Chapter navigation.
 *  variant="rail" → compact numbered rail fixed at the left edge (Home)
 *  variant="list" → sticky numbered list with a sliding indicator (brief)
 * chapters: [{ id, num, title }]; active: id of the chapter being read.
 */
export default function ChapterIndex({ chapters, active, variant = 'list', title = 'In this brief' }) {
  const listRef = useRef(null);
  const indRef = useRef(null);

  useLayoutEffect(() => {
    if (variant !== 'list') return;
    const list = listRef.current;
    const ind = indRef.current;
    const link = list?.querySelector('a[aria-current="true"]');
    if (!list || !ind || !link) return;
    ind.style.setProperty('--y', `${link.offsetTop}px`);
    ind.style.setProperty('--h', `${link.offsetHeight}px`);
  }, [active, variant, chapters.length]);

  if (variant === 'rail') {
    return (
      <nav className="chapter-rail" aria-label="Chapters">
        {chapters.map((c) => (
          <a key={c.id} href={`#${c.id}`} aria-current={active === c.id ? 'true' : undefined} onClick={(e) => go(e, c.id)}>
            <span className="tick" aria-hidden="true" />{c.num}<span className="label">{c.title}</span>
          </a>
        ))}
      </nav>
    );
  }
  return (
    <nav className="chapter-list" aria-label={title}>
      <h4>{title}</h4>
      <div className="chapter-list-body" ref={listRef}>
        <span className="indicator" ref={indRef} aria-hidden="true" />
        <ol>
        {chapters.map((c) => (
          <li key={c.id}>
            <a href={`#${c.id}`} aria-current={active === c.id ? 'true' : undefined} onClick={(e) => go(e, c.id)}>
              <span className="n">{c.num}</span><span>{c.title}</span>
            </a>
          </li>
        ))}
        </ol>
      </div>
    </nav>
  );
}

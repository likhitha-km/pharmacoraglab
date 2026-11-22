import { useEffect, useRef, useState } from 'react';

const MQ = '(prefers-reduced-motion: reduce)';
export const prefersReducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.(MQ).matches;
export const supportsScrollTimeline = () => typeof CSS !== 'undefined' && !!CSS.supports?.('animation-timeline: scroll()');

/** Live reduced-motion preference. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    const mq = window.matchMedia?.(MQ);
    if (!mq) return undefined;
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

/**
 * One shared IntersectionObserver for the whole app.
 * Elements opt in declaratively:
 *   data-reveal          → rises in once when it enters the viewport
 *   data-reveal="fade"   → fades in
 *   data-reveal="split"  → RevealHeading line reveal
 *   data-reveal-stagger  → its direct children rise in one after another
 * New elements (route changes, async data) are picked up by a MutationObserver.
 * Nothing is hidden unless html.motion-ready is set here, so content is always
 * visible without JavaScript or with reduced motion.
 */
export function useRevealObserver() {
  useEffect(() => {
    const root = document.documentElement;
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) { root.classList.remove('motion-ready'); return undefined; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    const SEL = '[data-reveal], [data-reveal-stagger], .chapter-head';
    // Remembered per observer, not on the element: React's development double-mount tears the first
    // observer down, and an element flag would stop the second one from ever watching those elements.
    const taken = new WeakSet();
    const take = (el) => {
      if (taken.has(el) || el.classList.contains('is-in')) return;
      taken.add(el);
      if (el.hasAttribute('data-reveal-stagger')) [...el.children].forEach((c, i) => c.style.setProperty('--i', String(i)));
      io.observe(el);
    };
    const scan = (node) => {
      if (node.nodeType !== 1) return;
      if (node.matches?.(SEL)) take(node);
      node.querySelectorAll?.(SEL).forEach(take);
    };
    scan(document.body);
    root.classList.add('motion-ready');
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes.forEach(scan);
        // children added to an already-revealed stagger group get their index too
        if (m.target.nodeType === 1 && m.target.hasAttribute?.('data-reveal-stagger')) {
          [...m.target.children].forEach((c, i) => c.style.setProperty('--i', String(i)));
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); };
  }, []);
}

/** Which chapter is being read: the one crossing a reading line ~15% down the viewport. */
export function useActiveChapter(ids) {
  const [active, setActive] = useState(ids[0] || null);
  const key = ids.join('|');
  useEffect(() => {
    if (!ids.length) return undefined;
    const visible = new Map();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) visible.set(e.target.id, e.isIntersecting);
      const current = ids.filter((id) => visible.get(id));
      if (current.length) setActive(current[current.length - 1]);
    }, { rootMargin: '-14% 0px -84% 0px', threshold: 0 });
    ids.forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    // At the very bottom the last chapter may never reach the reading line.
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
        if (atBottom) setActive(ids[ids.length - 1]);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { io.disconnect(); window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return active;
}

/**
 * Reading progress for browsers without CSS scroll timelines (or with reduced
 * motion): writes --p (0..1) on the bar in a rAF, no layout reads on scroll.
 * Also hides the bar on pages that barely scroll.
 */
export function useReadingProgress(ref, deps = []) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let max = 1;
    let frame = 0;
    const measure = () => {
      max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      el.classList.toggle('is-hidden', max < 240);
    };
    const needJs = !supportsScrollTimeline() || prefersReducedMotion();
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; el.style.setProperty('--p', String(Math.min(1, window.scrollY / max))); });
    };
    measure();
    if (needJs) onScroll();
    // Watch the app container (body is fixed at 100% height, so it never grows).
    const ro = new ResizeObserver(measure);
    ro.observe(document.querySelector('.app') || document.documentElement);
    if (needJs) window.addEventListener('scroll', onScroll, { passive: true });
    return () => { ro.disconnect(); window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Counts from 0 to `target` once `start` becomes true (workload numbers only). */
export function useCountUp(target, start, duration = 700) {
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0));
  const done = useRef(false);
  useEffect(() => {
    if (target == null) return undefined;
    if (prefersReducedMotion() || done.current) { setValue(target); return undefined; }
    if (!start) { setValue(0); return undefined; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / duration);
      setValue(Math.round(target * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick); else done.current = true;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, start, duration]);
  return value;
}

/** True once the element has entered the viewport (stays true). */
export function useInView(ref, { rootMargin = '0px 0px -10% 0px' } = {}) {
  const [inView, setInView] = useState(() => prefersReducedMotion() || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (inView || !ref.current) return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setInView(true); io.disconnect(); } }, { rootMargin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [inView]); // eslint-disable-line react-hooks/exhaustive-deps
  return inView;
}


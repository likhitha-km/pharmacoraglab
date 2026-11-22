import React, { useEffect, useRef } from 'react';

const POINTS = 20;      // how many points the trail's path follows
const HEAD = 0.5;       // how quickly the front catches the pointer (0–1 per frame)
const FOLLOW = 0.38;    // how quickly each point catches the one in front of it
const SPACING = 10;     // px between dots along the path
const MAX_DOTS = 18;

/**
 * A light dotted trail that follows the pointer. The normal cursor stays visible (so OS cursor size
 * and accessibility settings still apply); the dots are drawn behind it on one canvas, evenly spaced
 * along the path and fading towards the tail.
 * Only on devices with a fine pointer that can hover, never with reduced motion, and the animation
 * loop stops as soon as the trail has caught up with the pointer.
 */
export default function CursorTrail() {
  const ref = useRef(null);

  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!fine.matches || reduced.matches) return undefined;

    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const color = () => getComputedStyle(canvas).getPropertyValue('--trail').trim() || '19, 14, 48';
    let rgb = color();
    const pts = Array.from({ length: POINTS }, () => ({ x: 0, y: 0 }));
    let target = null;
    let raf = 0;

    const frame = () => {
      pts[0].x += (target.x - pts[0].x) * HEAD;
      pts[0].y += (target.y - pts[0].y) * HEAD;
      for (let i = 1; i < POINTS; i++) {
        pts[i].x += (pts[i - 1].x - pts[i].x) * FOLLOW;
        pts[i].y += (pts[i - 1].y - pts[i].y) * FOLLOW;
      }
      ctx.clearRect(0, 0, w, h);
      // Walk the path from the head, dropping a dot every SPACING px: even spacing at any speed.
      let dots = 0;
      let carry = 0;
      for (let i = 1; i < POINTS && dots < MAX_DOTS; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        let d = SPACING - carry;
        while (d <= len && dots < MAX_DOTS) {
          const t = d / len;
          const k = 1 - dots / MAX_DOTS; // 1 at the head, towards 0 at the tail
          ctx.fillStyle = `rgba(${rgb}, ${(0.42 * k).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 0.9 + 1.6 * k, 0, Math.PI * 2);
          ctx.fill();
          dots += 1;
          d += SPACING;
        }
        carry = len - (d - SPACING);
      }
      const tail = pts[POINTS - 1];
      if (Math.abs(tail.x - target.x) < 0.4 && Math.abs(tail.y - target.y) < 0.4) {
        ctx.clearRect(0, 0, w, h); // caught up: nothing to draw, stop until the pointer moves again
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(frame);
    };

    const onMove = (e) => {
      if (e.pointerType === 'touch') return;
      if (!target) pts.forEach((p) => { p.x = e.clientX; p.y = e.clientY; }); // start at the pointer, never fly in
      target = { x: e.clientX, y: e.clientY };
      if (!raf) { rgb = color(); raf = requestAnimationFrame(frame); }
    };
    const onLeave = () => { cancelAnimationFrame(raf); raf = 0; target = null; ctx.clearRect(0, 0, w, h); };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={ref} className="cursor-trail" aria-hidden="true" />;
}

import React, { useLayoutEffect, useMemo, useRef } from 'react';

/**
 * Heading whose lines rise into view one after another (masked), the first time
 * it scrolls into view. Lines are measured from the real layout, and re-measured
 * on resize, so wrapping is always correct.
 *   <RevealHeading as="h1" text="Investigations" />
 *   <RevealHeading as="h1" parts={[{ text: 'Ask anything about ' }, { text: 'drug safety.', em: true }, { br: true }, { text: 'Get evidence.' }]} />
 * Screen readers get the plain text via aria-label; the split spans are hidden from them.
 */
export default function RevealHeading({ as: Tag = 'h2', text, parts, delay = 0, className = '', underlineEm = false, ...rest }) {
  const ref = useRef(null);
  const segments = useMemo(() => parts || [{ text: String(text ?? '') }], [parts, text]);
  const label = segments.map((s) => (s.br ? ' ' : s.text)).join('').replace(/\s+/g, ' ').trim();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let frame = 0;
    const measure = () => {
      const words = el.querySelectorAll('.sw');
      let line = -1;
      let top = null;
      words.forEach((w) => {
        if (top === null || Math.abs(w.offsetTop - top) > 4) { line += 1; top = w.offsetTop; }
        w.style.setProperty('--line', String(line));
      });
    };
    measure();
    const ro = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); });
    ro.observe(el);
    return () => { ro.disconnect(); cancelAnimationFrame(frame); };
  }, [label]);

  let key = 0;
  const content = [];
  for (const seg of segments) {
    if (seg.br) { content.push(<br key={`b${key++}`} />); continue; }
    const words = seg.text.split(/(\s+)/);
    const nodes = words.map((w) => {
      if (!w) return null;
      if (/^\s+$/.test(w)) return ' ';
      return <span className="sw" key={`w${key++}`} aria-hidden="true"><span>{w}</span></span>;
    });
    if (seg.em) {
      content.push(
        <em key={`e${key++}`}>{nodes}{underlineEm && <span className="accent-underline" aria-hidden="true" />}</em>,
      );
    } else content.push(...nodes);
  }
  return (
    <Tag ref={ref} className={`split-heading ${className}`.trim()} data-reveal="split" aria-label={label} style={{ '--d': `${delay}ms` }} {...rest}>
      {content}
    </Tag>
  );
}

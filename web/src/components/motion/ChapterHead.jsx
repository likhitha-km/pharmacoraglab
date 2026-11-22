import React from 'react';
import RevealHeading from './RevealHeading.jsx';

/** Editorial chapter header: large numeral, kicker with growing rule, line-revealed title, lede. */
export default function ChapterHead({ num, kicker, title, lede }) {
  return (
    <header className="chapter-head">
      <span className="chapter-watermark" aria-hidden="true">{num}</span>
      <span className="chapter-num" aria-hidden="true">{num}</span>
      <span className="chapter-kicker"><span className="chapter-rule" aria-hidden="true" />{kicker}</span>
      <RevealHeading as="h2" text={title} />
      {lede && <p className="chapter-lede" data-reveal="fade" style={{ '--d': '240ms' }}>{lede}</p>}
    </header>
  );
}

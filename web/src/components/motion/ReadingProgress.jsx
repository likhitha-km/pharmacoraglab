import React, { useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useReadingProgress } from '../../hooks/motion.js';

/** Thin teal bar under the top bar showing how far down the page you are. */
export default function ReadingProgress() {
  const ref = useRef(null);
  const loc = useLocation();
  useReadingProgress(ref, [loc.pathname, loc.search]);
  return <div className="reading-progress" ref={ref} aria-hidden="true"><span /></div>;
}

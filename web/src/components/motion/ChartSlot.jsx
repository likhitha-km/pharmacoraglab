import React, { useRef } from 'react';
import { useInView } from '../../hooks/motion.js';

/** Reserves the chart's space and only draws it once it scrolls into view, so its build-up is seen. */
export default function ChartSlot({ height = 260, children }) {
  const ref = useRef(null);
  const inView = useInView(ref);
  return <div ref={ref} className="chart-slot" style={{ '--slot-h': `${height}px` }}>{inView ? children : null}</div>;
}

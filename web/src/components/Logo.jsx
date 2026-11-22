import React from 'react';
import '../logo.css';

const BRAND = `${import.meta.env.BASE_URL}brand/`;

/**
 * The PharmacoRAG logo. Four versions are present and CSS shows one: the full wordmark or just the
 * monogram (`compact`, or a narrow top bar), with ink lettering on light surfaces and cream lettering
 * in dark mode or on an ink panel (`tone="cream"`). Hidden versions never load.
 */
export default function Logo({ height = 40, tone = 'auto', compact = false, className = '' }) {
  const img = (cls, file) => <img className={cls} src={`${BRAND}${file}`} alt="PharmacoRAG" loading="lazy" decoding="async" />;
  return (
    <span className={`logo${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`} data-tone={tone} style={{ '--logo-h': `${height}px` }}>
      {img('logo-full logo-ink', 'logo.webp')}
      {img('logo-full logo-cream', 'logo-light.webp')}
      {img('logo-mark logo-ink', 'mark.webp')}
      {img('logo-mark logo-cream', 'mark-light.webp')}
    </span>
  );
}

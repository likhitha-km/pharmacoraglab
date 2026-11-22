// Turns raw regulatory text (US label sections, abstracts) into calm, readable prose:
// shouting capitals become sentence case, section numbers and cross-references go,
// and inline bullets become a real list. Wording is never changed.
const KEEP = new Set(['FDA', 'US', 'USA', 'UK', 'EU', 'WHO', 'SJS', 'TEN', 'DRESS', 'HLA', 'HIV', 'AIDS', 'ECG', 'EKG', 'QT', 'QTC', 'CNS', 'ICU', 'NSAID', 'NSAIDS', 'ACE', 'ARB', 'MAOI', 'MAOIS', 'SSRI', 'SSRIS', 'ALT', 'AST', 'INR', 'II', 'III', 'IV', 'DNA', 'RNA', 'BMI', 'COPD', 'GI', 'IU', 'CDSCO', 'PVPI', 'IPC']);

const EPONYMS = { 'STEVENS-JOHNSON': 'Stevens-Johnson', LYELL: 'Lyell', REYE: 'Reye', 'GUILLAIN-BARRE': 'Guillain-Barré', PARKINSON: 'Parkinson', ALZHEIMER: 'Alzheimer', CROHN: 'Crohn' };

function fixWord(w, first) {
  const core = w.replace(/^[^A-Za-z]+|[^A-Za-z0-9*]+$/g, '');
  if (!core) return w;
  const ep = EPONYMS[core.toUpperCase().replace(/[’']S$/, '')];
  if (ep) return w.replace(core.replace(/[’']S$/i, ''), ep).replace(/[’']S\b/, "'s");
  if (KEEP.has(core.toUpperCase().replace(/S$/, '')) || KEEP.has(core.toUpperCase()) || /\d|\*/.test(core)) return w;
  const lower = w.toLowerCase();
  return first ? lower.replace(/[a-z]/, (c) => c.toUpperCase()) : lower;
}

/** Sentence-case runs of three or more ALL-CAPS words; leave normal text alone. */
function calmCaps(text) {
  return text.replace(/\b(?:[A-Z][A-Z0-9*()/,'’-]*[\s:;.]+){2,}[A-Z][A-Z0-9*()/'’-]*\b/g, (run, offset) => {
    const before = text.slice(0, offset).trimEnd();
    let first = before === '' || /[.:!?]$/.test(before);
    const out = run.split(/(\s+)/).map((part) => {
      if (/^\s+$/.test(part)) return part;
      const out = fixWord(part, first);
      first = /[.:!?]$/.test(part);
      return out;
    }).join('');
    // A shouted heading glued to normal prose ("WARNING: LACTIC ACIDOSIS Postmarketing…") ends as a sentence.
    const next = text.slice(offset + run.length);
    return /^\s+[A-Z][a-z]/.test(next) && !/[.:;!?]$/.test(out) ? out + '.' : out;
  });
}

export function readable(raw) {
  if (!raw) return '';
  let t = String(raw).replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*\[\s*see [^\]]*\]/gi, '');                     // [see Warnings and Precautions (5.1)]
  t = t.replace(/\s*\(\s*\d+(?:\.\d+)*\s*(?:,\s*\d+(?:\.\d+)*\s*)*\)/g, ''); // ( 4 ), (5.1, 5.2)
  t = t.replace(/^\d+(?:\.\d+)*\s+(?=[A-Z])/, '');                  // leading "4 CONTRAINDICATIONS"
  t = t.replace(/^([A-Z][A-Z &/-]{3,}?)\s+(?=[A-Z][a-z])/, (_, h) => `${h[0]}${h.slice(1).toLowerCase()}: `); // "CONTRAINDICATIONS Metformin…"
  t = t.replace(/(\d)\s?m\s2\b/g, '$1 m²');                         // 1.73 m 2
  t = calmCaps(t);
  return t.replace(/\s+([.,;:)])/g, '$1').replace(/\(\s+/g, '(').trim();
}

/** Readable text, with inline "•" bullets rendered as a list. `drop` removes a leading heading that repeats the card title. */
export function Prose({ text, max = 900, drop, className = 'prose' }) {
  let t = readable(text);
  if (drop) t = t.replace(new RegExp(`^${drop}\\s*[:.]?\\s*`, 'i'), '');
  const cut = t.length > max ? t.slice(0, t.lastIndexOf(' ', max)) + '…' : t;
  const [lead, ...all] = cut.split(/\s*•\s*/);
  const seen = new Set();
  const items = all.filter((i) => { const k = i.toLowerCase().replace(/[^a-z0-9]+/g, ''); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  return (
    <div className={className}>
      {lead && <p>{lead}</p>}
      {items.length > 0 && <ul>{items.map((i, n) => <li key={n}>{i}</li>)}</ul>}
    </div>
  );
}

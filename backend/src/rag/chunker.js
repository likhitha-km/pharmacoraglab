// ─── Text Chunker ─────────────────────────────────────────────────────────────

/**
 * Split text into overlapping chunks
 * @param {string} text       - Input text
 * @param {number} chunkSize  - Characters per chunk (default 512)
 * @param {number} overlap    - Overlap between chunks (default 64)
 * @returns {Array<{text, startChar, endChar, chunkIndex}>}
 */
export function chunkText(text, chunkSize = 512, overlap = 64) {
  if (!text || text.trim().length === 0) return [];

  const chunks = [];
  let startChar = 0;
  let chunkIndex = 0;

  while (startChar < text.length) {
    const endChar = Math.min(startChar + chunkSize, text.length);
    const chunkText = text.slice(startChar, endChar).trim();

    if (chunkText.length > 20) { // Skip tiny fragments
      chunks.push({
        text: chunkText,
        startChar,
        endChar,
        chunkIndex,
      });
    }

    if (endChar >= text.length) break;
    startChar = endChar - overlap;
    chunkIndex++;
  }

  return chunks;
}

// ─── FAERS Report Chunker ─────────────────────────────────────────────────────

const OUTCOME_MAP = {
  '1': 'Recovered/Resolved',
  '2': 'Recovering/Resolving',
  '3': 'Not recovered/Not resolved',
  '4': 'Recovered with sequelae',
  '5': 'Fatal',
  '6': 'Unknown',
};

const REPORTER_MAP = {
  '1': 'Physician',
  '2': 'Pharmacist',
  '3': 'Other health professional',
  '4': 'Lawyer',
  '5': 'Consumer or non-health professional',
};

/**
 * Convert a raw FAERS JSON report into a text chunk with metadata
 * @param {object} report - Raw FAERS adverse event report
 * @returns {{ text: string, metadata: object } | null}
 */
export function chunkFAERSReport(report) {
  try {
    // Extract drug names
    const drugs = (report.patient?.drug || [])
      .map((d) => d.medicinalproduct || d.openfda?.generic_name?.[0] || 'Unknown drug')
      .filter(Boolean)
      .slice(0, 5);

    // Extract reactions
    const reactions = (report.patient?.reaction || [])
      .map((r) => r.reactionmeddrapt)
      .filter(Boolean);

    // Extract outcomes
    const outcomes = (report.patient?.reaction || [])
      .map((r) => OUTCOME_MAP[r.reactionoutcome] || 'Unknown')
      .filter((o) => o !== 'Unknown');

    // Seriousness flags
    const seriousFlags = [];
    if (report.serious === '1' || report.serious === 1) seriousFlags.push('Serious');
    if (report.seriousnessdeath === '1') seriousFlags.push('Fatal outcome');
    if (report.seriousnesshospitalization === '1') seriousFlags.push('Hospitalization required');
    if (report.seriousnesslifethreatening === '1') seriousFlags.push('Life-threatening');
    if (report.seriousnessdisabling === '1') seriousFlags.push('Disabling');
    if (seriousFlags.length === 0) seriousFlags.push('Non-serious');

    // Reporter
    const reporterQualification = report.primarysource?.qualification;
    const reporter = REPORTER_MAP[reporterQualification] || 'Unknown reporter';

    // Country
    const country = report.occurcountry || report.primarysource?.reportercountry || 'Unknown';

    // Date
    const date = report.receivedate
      ? `${report.receivedate.slice(0, 4)}-${report.receivedate.slice(4, 6)}-${report.receivedate.slice(6, 8)}`
      : 'Unknown date';

    // Build natural language chunk
    const text = [
      `Adverse event report [ID: ${report.safetyreportid || 'N/A'}] for ${drugs.join(', ')}.`,
      `Patient experienced: ${reactions.length > 0 ? reactions.join(', ') : 'unspecified reactions'}.`,
      `Outcome: ${outcomes.length > 0 ? [...new Set(outcomes)].join(', ') : 'Unknown'}.`,
      `Seriousness: ${seriousFlags.join(', ')}.`,
      `Reported by: ${reporter}.`,
      `Country: ${country}.`,
      `Report date: ${date}.`,
    ].join(' ');

    const metadata = {
      source: 'FDA FAERS',
      source_type: 'faers',
      drug: drugs[0] || 'Unknown',
      all_drugs: drugs.join(', '),
      adr: reactions.slice(0, 3).join(', '),
      severity: seriousFlags.includes('Fatal outcome') ? 'fatal'
        : seriousFlags.includes('Life-threatening') ? 'serious'
        : seriousFlags.includes('Hospitalization required') ? 'serious'
        : seriousFlags.includes('Serious') ? 'moderate'
        : 'mild',
      outcome: outcomes[0] || 'Unknown',
      year: report.receivedate ? report.receivedate.slice(0, 4) : 'Unknown',
      country,
      report_id: report.safetyreportid || 'N/A',
      is_fatal: seriousFlags.includes('Fatal outcome') ? 'true' : 'false',
    };

    return { text, metadata };
  } catch (err) {
    console.warn('[Chunker] Failed to chunk FAERS report:', err.message);
    return null;
  }
}

// ─── CDSCO Alert Chunker ──────────────────────────────────────────────────────

/**
 * Convert a CDSCO safety alert into a text chunk with metadata
 * @param {object} alert - CDSCO alert object
 * @returns {{ text: string, metadata: object }}
 */
export function chunkCDSCOAlert(alert) {
  const text = [
    `CDSCO Safety Alert: ${alert.alert_type?.toUpperCase() || 'SAFETY ALERT'} for ${alert.drug}.`,
    `Date: ${alert.date}.`,
    `Description: ${alert.description}`,
    alert.meddra_terms?.length > 0
      ? `MedDRA terms: ${alert.meddra_terms.join(', ')}.`
      : '',
    `Source: ${alert.source_url || 'CDSCO India'}.`,
  ].filter(Boolean).join(' ');

  const metadata = {
    source: 'CDSCO India',
    source_type: 'cdsco',
    drug: alert.drug,
    alert_type: alert.alert_type || 'safety_alert',
    date: alert.date,
    source_url: alert.source_url || '',
    meddra_terms: (alert.meddra_terms || []).join(', '),
  };

  return { text, metadata };
}

// ─── Drug Label Chunker ───────────────────────────────────────────────────────

/**
 * Convert a drug label section into a text chunk with metadata
 * @param {string} drugName    - Drug name
 * @param {string} section     - Label section name
 * @param {string} content     - Section text content
 * @returns {{ text: string, metadata: object }}
 */
export function chunkDrugLabel(drugName, section, content) {
  const text = `Drug Label [${drugName}] - ${section}: ${content}`;

  const metadata = {
    source: 'FDA DailyMed / CDSCO',
    source_type: 'label',
    drug: drugName,
    section,
  };

  return { text, metadata };
}

// ─── WHO VigiAccess Chunker ───────────────────────────────────────────────────

/**
 * Convert WHO VigiAccess aggregate data into a text chunk
 * @param {object} entry - WHO VigiAccess drug entry
 * @returns {{ text: string, metadata: object }}
 */
export function chunkWHOEntry(entry) {
  const text = [
    `WHO VigiAccess data for ${entry.drug}.`,
    `Total global adverse event reports: ${entry.total_reports?.toLocaleString() || 'N/A'}.`,
    entry.top_reactions?.length > 0
      ? `Top reported reactions: ${entry.top_reactions.join(', ')}.`
      : '',
    entry.serious_reports !== undefined
      ? `Serious reports: ${entry.serious_reports?.toLocaleString() || 'N/A'} (${entry.serious_percentage || 'N/A'}%).`
      : '',
    entry.fatal_reports !== undefined
      ? `Fatal reports: ${entry.fatal_reports?.toLocaleString() || 'N/A'}.`
      : '',
    `Data as of: ${entry.as_of_date || 'N/A'}.`,
    `Source: WHO VigiAccess global pharmacovigilance database.`,
  ].filter(Boolean).join(' ');

  const metadata = {
    source: 'WHO VigiAccess',
    source_type: 'who',
    drug: entry.drug,
    total_reports: String(entry.total_reports || 0),
    as_of_date: entry.as_of_date || 'N/A',
  };

  return { text, metadata };
}

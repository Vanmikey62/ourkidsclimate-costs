// B.C. Historical Orders and Alerts (DataBC, Open Government Licence – British Columbia):
// fetch, remove exact duplicates and write the compact CSV the site builds from
// (data/evacuation-areas.csv). Plain JavaScript with no imports, so the OKC-22 n8n Code node
// runs the same functions (the build script strips the `export` keywords).

export const EVAC_WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature'
  + '&typeName=pub:WHSE_HUMAN_CULTURAL_ECONOMIC.EMRG_ORDER_ALERT_AREAS_HIST_SP&outputFormat=application/json'
  + '&sortBy=EMRG_OAAH_SYSID';

// Columns kept, in CSV order. Geometry is left out.
export const EVAC_FIELDS = ['EMRG_OAAH_SYSID', 'EVENT_TYPE', 'EVENT_NUMBER', 'EVENT_NAME', 'ORDER_ALERT_NAME',
  'ORDER_ALERT_STATUS', 'ISSUING_AGENCY', 'MUNICIPALITY', 'REGIONAL_DISTRICT_CODE', 'EVENT_START_DATE',
  'START_ORDER_DATE', 'START_ALERT_DATE', 'START_TACTICAL_EVACUATION_DATE', 'ALL_CLEAR_DATE',
  'MULTI_SOURCED_POPULATION', 'MULTI_SOURCED_HOMES'];

// About half the records are exact copies of another one under a different SYSID.
// Two records are the same area when all of these match; the lowest SYSID is kept.
export const EVAC_DEDUPE_KEY = ['EVENT_TYPE', 'EVENT_NUMBER', 'EVENT_NAME', 'ORDER_ALERT_NAME', 'START_ORDER_DATE',
  'START_ALERT_DATE', 'START_TACTICAL_EVACUATION_DATE', 'ALL_CLEAR_DATE', 'MULTI_SOURCED_POPULATION',
  'MULTI_SOURCED_HOMES', 'ISSUING_AGENCY', 'MUNICIPALITY'];

export function evacPageUrl(startIndex, count = 5000) {
  return `${EVAC_WFS}&count=${count}&startIndex=${startIndex}&propertyName=${EVAC_FIELDS.join(',')}`;
}

/** Normalizes one WFS feature's properties: dates as YYYY-MM-DD, numbers as numbers, text trimmed. */
export function evacRecord(p) {
  const r = {};
  for (const f of EVAC_FIELDS) {
    let v = p[f];
    if (v == null || v === '') v = null;
    else if (/_DATE$/.test(f)) v = String(v).slice(0, 10);
    else if (/^(MULTI_SOURCED_|EMRG_OAAH_SYSID)/.test(f)) v = Number(v);
    else v = String(v).replace(/\s+/g, ' ').trim();
    r[f] = v;
  }
  return r;
}

/** Drops exact duplicates (see EVAC_DEDUPE_KEY), keeping the lowest SYSID, sorted by SYSID. */
export function dedupeEvac(records) {
  const seen = new Map();
  for (const r of [...records].sort((a, b) => a.EMRG_OAAH_SYSID - b.EMRG_OAAH_SYSID)) {
    const k = EVAC_DEDUPE_KEY.map((f) => r[f] ?? '').join('\u0001');
    if (!seen.has(k)) seen.set(k, r);
  }
  return [...seen.values()];
}

const csvCell = (v) => (v == null ? '' : /[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

/** The CSV committed to the repo: a header row, then one row per area, sorted by SYSID. */
export function evacCsv(records) {
  return `${[EVAC_FIELDS.join(','), ...records.map((r) => EVAC_FIELDS.map((f) => csvCell(r[f])).join(','))].join('\n')}\n`;
}

/** Reads that CSV back into records. */
export function parseEvacCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((cells) => Object.fromEntries(head.map((f, i) => {
    const v = cells[i] ?? '';
    if (v === '') return [f, null];
    return [f, /^(MULTI_SOURCED_|EMRG_OAAH_SYSID)/.test(f) ? Number(v) : v];
  })));
}

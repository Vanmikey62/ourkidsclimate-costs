// Loads the data files for the Astro pages and prepares what each page shows.
import eventsFile from '../../data/events.json';
import regionsFile from '../../data/regions.json';
import cpi from '../../data/cpi-bc.json';
import evacCsvText from '../../data/evacuation-areas.csv?raw';
import { parseEvacCsv } from './evac-areas.js';
import { buildEvacuations, EVAC_FIRST_YEAR } from './evacuations.js';
import {
  HAZARDS, COMPLETENESS, COST_STATUS, MEDIA_KINDS,
  activeCosts, newestFirst, cpiReady, eventTotals, hazardTotals, toReal, formatCAD, formatYM,
} from './core.js';

export const UPDATED = eventsFile.updated;
export const REGIONS = regionsFile.regions;
export const REGION_NAME = Object.fromEntries(REGIONS.map((r) => [r.key, r.name]));
export const CPI = cpi;
export const CPI_READY = cpiReady(eventsFile.events, cpi);
export const FIRST_YEAR = 2000;
export const LAST_YEAR = Math.max(new Date().getFullYear(), ...eventsFile.events.map((e) => Number(e.start.slice(0, 4))));

/** Evacuation orders and alerts (B.C. Historical Orders and Alerts, 2017 onward), grouped and linked to cards. */
export const EVAC = buildEvacuations(parseEvacCsv(evacCsvText), eventsFile.events, regionsFile.regions);
export { EVAC_FIRST_YEAR };

export function formatDate(ymd) {
  if (!ymd) return '';
  return new Date(`${ymd}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
}

/** Display value pair for one amount: as reported, and in base-year dollars. */
function money(amount, dollarYear) {
  const n = formatCAD(amount);
  const r = formatCAD(toReal(amount, dollarYear, cpi));
  return { n, r: r || n };
}

function prepare(e) {
  const totals = eventTotals(e, cpi);
  const active = activeCosts(e);
  const box = (type) => {
    const recs = active.filter((c) => c.type === type);
    const t = totals[type];
    const latest = recs[recs.length - 1];
    // Nothing counted here, but figures counted on another card (in_total: false): show those, muted.
    const elsewhere = t.nominal == null ? recs.filter((c) => c.amount_cad != null) : [];
    const sumOf = (f) => { const v = elsewhere.map(f); return !v.length || v.some((x) => x == null) ? null : v.reduce((s, x) => s + x, 0); };
    const en = sumOf((c) => c.amount_cad);
    const er = sumOf((c) => toReal(c.amount_cad, c.dollar_year, cpi));
    return {
      n: formatCAD(t.nominal) || formatCAD(en),
      r: formatCAD(t.real) || formatCAD(t.nominal) || formatCAD(er) || formatCAD(en),
      known: t.nominal != null,
      elsewhere: en != null,
      note: [...new Set(recs.map((c) => c.note).filter(Boolean))].join(' · ') || (latest ? COST_STATUS[latest.status] : 'No record yet'),
      status: latest ? COST_STATUS[latest.status] : null,
    };
  };
  // Show the full record list once any figure has been revised.
  const history = e.costs.length > active.length
    ? [...e.costs]
      .sort((a, b) => (a.as_of || '9999').localeCompare(b.as_of || '9999'))
      .map((c) => ({
        label: `${c.note || COST_STATUS[c.status]}${c.as_of ? ` · ${formatDate(c.as_of)}` : ''}`,
        value: c.amount_cad == null ? null : money(c.amount_cad, c.dollar_year),
        superseded: !active.includes(c),
        url: c.source_url,
      }))
    : [];
  return {
    ...e,
    year: Number(e.start.slice(0, 4)),
    hazardName: HAZARDS[e.hazard].name,
    // Other hazards named on this event's cost records (e.g. the Lytton fire in the heat dome).
    alsoHazards: [...new Set(e.costs.map((c) => c.hazard).filter((h) => h && h !== e.hazard))].map((h) => ({ key: h, ...HAZARDS[h] })),
    color: HAZARDS[e.hazard].color,
    completenessLabel: COMPLETENESS[e.completeness],
    regionNames: e.regions.map((k) => REGION_NAME[k]),
    insured: box('insured'),
    public: box('public'),
    totals,
    history,
    evac: EVAC.events[e.id] || null,
    media: (e.media || []).map((m) => ({ ...m, dateLabel: formatYM(m.date), kindLabel: MEDIA_KINDS[m.kind] })),
  };
}

/** Newest first; a wildfire season card follows that year's other events. */
export const EVENTS = eventsFile.events.map(prepare).sort(newestFirst);
export const HAZARDS_USED = Object.entries(HAZARDS)
  .filter(([k]) => EVENTS.some((e) => e.hazard === k))
  .map(([key, h]) => ({ key, ...h }));

/** Small per-event payload the browser uses to add up totals for a region. */
export const CLIENT_TOTALS = EVENTS.map((e) => ({
  id: e.id,
  title: e.title,
  year: e.year,
  hazard: e.hazard,
  regions: e.regions,
  insured: e.totals.insured,
  public: e.totals.public,
  byHazard: hazardTotals(e, cpi),
}));

export const DATA_FILES = { eventsFile, regionsFile, cpi };

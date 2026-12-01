// Loads the data files for the Astro pages and prepares what each page shows.
import eventsFile from '../../data/events.json';
import regionsFile from '../../data/regions.json';
import cpi from '../../data/cpi-bc.json';
import {
  HAZARDS, COMPLETENESS, COST_STATUS, MEDIA_KINDS,
  activeCosts, cpiReady, eventTotals, hazardTotals, toReal, formatCAD, formatYM,
} from './core.js';

export const UPDATED = eventsFile.updated;
export const REGIONS = regionsFile.regions;
export const REGION_NAME = Object.fromEntries(REGIONS.map((r) => [r.key, r.name]));
export const CPI = cpi;
export const CPI_READY = cpiReady(eventsFile.events, cpi);
export const FIRST_YEAR = 2000;
export const LAST_YEAR = Math.max(new Date().getFullYear(), ...eventsFile.events.map((e) => Number(e.start.slice(0, 4))));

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
    return {
      n: formatCAD(t.nominal),
      r: formatCAD(t.real) || formatCAD(t.nominal),
      known: t.nominal != null,
      note: recs.map((c) => c.note).filter(Boolean).join(' · ') || (latest ? COST_STATUS[latest.status] : 'No record yet'),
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
    media: (e.media || []).map((m) => ({ ...m, dateLabel: formatYM(m.date), kindLabel: MEDIA_KINDS[m.kind] })),
  };
}

/** Newest first. */
export const EVENTS = eventsFile.events.map(prepare).sort((a, b) => b.start.localeCompare(a.start));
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

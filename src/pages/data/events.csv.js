// One row per event, with the counted (latest, not superseded) totals.
import { EVENTS, CPI } from '../../lib/data.js';
import { toCSV, csvResponse } from '../../lib/csv.js';

export function GET() {
  const base = CPI.base_year;
  const cols = ['id', 'title', 'hazard', 'start', 'end', 'regions', 'places', 'completeness',
    'insured_cad_as_reported', 'public_cad_as_reported',
    `insured_cad_${base || 'adjusted'}`, `public_cad_${base || 'adjusted'}`, 'attribution_url', 'summary'];
  const rows = EVENTS.map((e) => ({
    id: e.id, title: e.title, hazard: e.hazard, start: e.start, end: e.end,
    regions: e.regionNames, places: e.places, completeness: e.completeness,
    insured_cad_as_reported: e.totals.insured.nominal, public_cad_as_reported: e.totals.public.nominal,
    [cols[10]]: e.totals.insured.real, [cols[11]]: e.totals.public.real,
    attribution_url: e.attribution?.url, summary: e.summary,
  }));
  return csvResponse(toCSV(cols, rows));
}

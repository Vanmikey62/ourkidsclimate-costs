// The source data file, published as-is (plus the region names and CPI table it depends on).
import { DATA_FILES } from '../../lib/data.js';

export function GET() {
  const { eventsFile, regionsFile, cpi } = DATA_FILES;
  const body = {
    about: 'B.C. weather and climate disaster costs since 2000. Amounts are CAD as reported (dollar_year); null means not yet checked against a source. See /methods/.',
    updated: eventsFile.updated,
    events: eventsFile.events,
    regions: regionsFile.regions,
    cpi,
  };
  return new Response(JSON.stringify(body, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

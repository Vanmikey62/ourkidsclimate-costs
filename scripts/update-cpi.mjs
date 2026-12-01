// Fills data/cpi-bc.json from Statistics Canada's Web Data Service:
//  - annual averages, B.C. all-items, Table 18-10-0005-01 (vector v41694760), 2000 on;
//  - for any later year that has cost figures but no annual average yet, a provisional value:
//    the average of that year's published monthly CPI, Table 18-10-0004-01 (vector v41692462).
// base_year is the latest year with an official annual average.
// Usage: node scripts/update-cpi.mjs   (run each January, when the new annual average is out)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const WDS = 'https://www150.statcan.gc.ca/t1/wds/rest/getDataFromCubePidCoordAndLatestNPeriods';
const BC_ALL_ITEMS = '26.2.0.0.0.0.0.0.0.0';

async function series(productId, latestN) {
  const r = await fetch(WDS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ productId, coordinate: BC_ALL_ITEMS, latestN }]) });
  if (!r.ok) throw new Error(`Statistics Canada returned ${r.status}`);
  const [res] = await r.json();
  if (res.status !== 'SUCCESS') throw new Error(`Statistics Canada: ${JSON.stringify(res).slice(0, 200)}`);
  return res.object.vectorDataPoint.map((p) => ({ period: p.refPer.slice(0, 7), value: p.value }));
}

const annual = (await series(18100005, 60)).filter((p) => Number(p.period.slice(0, 4)) >= 2000);
const values = Object.fromEntries(annual.map((p) => [p.period.slice(0, 4), p.value]));
const baseYear = Math.max(...Object.keys(values).map(Number));

// Years used by cost figures that have no annual average yet.
const events = JSON.parse(readFileSync(join(root, 'data/events.json'), 'utf8')).events;
const needed = [...new Set(events.flatMap((e) => e.costs).filter((c) => c.amount_cad != null).map((c) => c.dollar_year))]
  .filter((y) => values[y] == null).sort();
const provisional = {};
if (needed.length) {
  const monthly = await series(18100004, 36);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  for (const y of needed) {
    const months = monthly.filter((p) => p.period.startsWith(`${y}-`));
    if (!months.length) throw new Error(`No monthly CPI for ${y} yet`);
    values[y] = Math.round((months.reduce((s, p) => s + p.value, 0) / months.length) * 10) / 10;
    const last = MONTHS[Number(months.at(-1).period.slice(5)) - 1];
    provisional[y] = `Average of the January–${last} ${y} monthly index (Table 18-10-0004-01); replaced by the annual average when Statistics Canada publishes it.`;
  }
}

const out = {
  _note: 'Filled by scripts/update-cpi.mjs. Run it each January. base_year is the latest year with an official annual average; figures are shown in base-year dollars.',
  source: 'Statistics Canada, Table 18-10-0005-01, Consumer Price Index, annual average, British Columbia, all-items (2002=100)',
  source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000501',
  base_year: baseYear,
  updated: new Date().toISOString().slice(0, 10),
  values,
  provisional,
};
writeFileSync(join(root, 'data/cpi-bc.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(`base_year ${baseYear}, ${Object.keys(values).length} years (${Object.keys(values)[0]}–${Object.keys(values).at(-1)})${needed.length ? `, provisional: ${needed.map((y) => `${y}=${values[y]}`).join(', ')}` : ''}`);

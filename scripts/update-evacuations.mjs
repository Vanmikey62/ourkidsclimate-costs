// Refreshes data/evacuation-areas.csv from the B.C. Historical Orders and Alerts dataset.
// The weekly n8n workflow OKC-22 does the same thing; this script is for running it by hand.
// Usage: node scripts/update-evacuations.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { evacPageUrl, evacRecord, dedupeEvac, evacCsv } from '../src/lib/evac-areas.js';

const out = new URL('../data/evacuation-areas.csv', import.meta.url);
const records = [];
for (let start = 0; ; start += 5000) {
  const res = await fetch(evacPageUrl(start));
  if (!res.ok) throw new Error(`WFS ${res.status} at ${start}`);
  const page = await res.json();
  records.push(...page.features.map((f) => evacRecord(f.properties)));
  if (page.features.length < 5000) break;
}
const kept = dedupeEvac(records);
const csv = evacCsv(kept);
const before = existsSync(out) ? readFileSync(out, 'utf8') : '';
if (csv === before) console.log(`No change (${kept.length} areas from ${records.length} records).`);
else { writeFileSync(out, csv); console.log(`Wrote ${kept.length} areas (from ${records.length} records).`); }

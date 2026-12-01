// Checks data/*.json before every build and on every pull request.
// Usage: node scripts/validate.mjs   (exit code 1 if anything is wrong)
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { validate } from '../src/lib/core.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

let errors;
try {
  const events = read('data/events.json');
  const regions = read('data/regions.json');
  const cpi = read('data/cpi-bc.json');
  errors = validate(events, regions, cpi);
  for (const e of events.events) {
    if (e.image && !existsSync(join(root, 'public', e.image.file))) {
      errors.push(`event ${e.id}: image file public${e.image.file} is missing`);
    }
  }
  if (errors.length === 0) {
    const n = events.events.length;
    const checked = events.events.flatMap((e) => e.costs).filter((c) => c.amount_cad != null).length;
    console.log(`data OK: ${n} events, ${checked} checked cost figures`);
  }
} catch (err) {
  errors = [`could not read data files: ${err.message}`];
}

if (errors.length) {
  console.error(`Data check failed (${errors.length}):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

// Runs OKC-22's Code nodes locally against the live B.C. service and checks the CSV matches
// what scripts/update-evacuations.mjs wrote. Usage: node n8n/okc-22/test-code-nodes.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { CODE } from '../build-okc-22.mjs';
import { evacPageUrl } from '../../src/lib/evac-areas.js';

const run = (code, items) => new Function('$input', 'Buffer', code)({ all: () => items, first: () => items[0] }, Buffer);

const pages = run(CODE.pages, []);
assert.equal(pages.length, 3);
assert.equal(pages[1].json.start, 5000);
const responses = [];
for (const p of pages) responses.push({ json: await (await fetch(evacPageUrl(p.json.start))).json() });
const out = run(CODE.csv, responses)[0].json;
const file = readFileSync(new URL('../../data/evacuation-areas.csv', import.meta.url), 'utf8');
assert.equal(Buffer.from(out.b64, 'base64').toString('utf8'), out.csv);
assert.equal(out.csv, file, 'n8n output matches the committed CSV (rerun scripts/update-evacuations.mjs if the source changed)');
assert.throws(() => run(CODE.csv, [{ json: { features: [], numberMatched: 0 } }]), /Only 0 records/);
console.log(`OKC-22 Code nodes OK: ${out.areas} areas from ${out.records} records`);

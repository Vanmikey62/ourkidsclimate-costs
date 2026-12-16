// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, activeCosts, eventTotals, hazardTotals, cpiReady, toReal, formatCAD, newestFirst } from '../src/lib/core.js';

const regions = JSON.parse(readFileSync(new URL('../data/regions.json', import.meta.url), 'utf8'));
const cpi = { base_year: 2025, values: { 2021: 140, 2025: 168 } }; // made-up index values for the test

const rec = (o) => ({ program: 'IBC / CatIQ', dollar_year: 2021, as_of: '2022-01-15', source_org: 'IBC',
  source_url: 'https://example.org/r', supersedes: null, in_total: true, note: null, ...o });
const event = (costs) => ({
  id: '2021-11-test', title: 'Test', hazard: 'flood', start: '2021-11', end: null, when: 'Nov 2021',
  regions: ['fraser-valley'], completeness: 'partial', summary: 'Test event.', costs, sources: [], media: [],
});

test('a revision replaces the figure it supersedes', () => {
  const e = event([
    rec({ id: 'i1', type: 'insured', amount_cad: 450e6, status: 'preliminary' }),
    rec({ id: 'i2', type: 'insured', amount_cad: 675e6, status: 'final', supersedes: 'i1', as_of: '2022-02-01' }),
  ]);
  assert.deepEqual(activeCosts(e).map((c) => c.id), ['i2']);
  assert.equal(eventTotals(e, cpi).insured.nominal, 675e6);
});

test('records marked in_total:false are not double counted', () => {
  const e = event([
    rec({ id: 'p1', type: 'public', amount_cad: 100e6, status: 'final', program: 'B.C. DFA' }),
    rec({ id: 'p2', type: 'public', amount_cad: 80e6, status: 'final', program: 'Federal DFAA', in_total: false }),
  ]);
  assert.equal(eventTotals(e, cpi).public.nominal, 100e6);
});

test('inflation adjustment uses CPI(base) / CPI(year)', () => {
  assert.equal(toReal(140e6, 2021, cpi), 168e6);
  const e = event([rec({ id: 'i1', type: 'insured', amount_cad: 140e6, status: 'final' })]);
  assert.equal(eventTotals(e, cpi).insured.real, 168e6);
  assert.equal(cpiReady([e], cpi), true);
  assert.equal(cpiReady([e], { base_year: null, values: {} }), false);
});

test('a year newer than the CPI table uses the latest value; a gap inside it does not', () => {
  assert.equal(toReal(168e6, 2027, cpi), 168e6);
  assert.equal(toReal(100e6, 2019, cpi), null);
  const e = event([rec({ id: 'i1', type: 'insured', amount_cad: 1e6, dollar_year: 2027, status: 'final' })]);
  assert.equal(cpiReady([e], cpi), true);
});

test('unchecked figures stay out of totals', () => {
  const e = event([rec({ id: 'i1', type: 'insured', amount_cad: null, status: 'to_verify', source_url: null })]);
  assert.deepEqual(eventTotals(e, cpi).insured, { nominal: null, real: null });
});

test('validation catches figures without a source', () => {
  const data = { updated: '2026-11-30', events: [event([rec({ id: 'i1', type: 'insured', amount_cad: 5e6, status: 'final', source_url: null })])] };
  const errs = validate(data, regions, cpi);
  assert.ok(errs.some((m) => m.includes('needs an https source_url')), errs.join('\n'));
});

test('validation catches unknown regions and bad supersedes', () => {
  const e = event([rec({ id: 'i2', type: 'insured', amount_cad: 5e6, status: 'final', supersedes: 'nope' })]);
  e.regions = ['atlantis'];
  const errs = validate({ updated: '2026-11-30', events: [e] }, regions, cpi);
  assert.ok(errs.some((m) => m.includes('unknown region')));
  assert.ok(errs.some((m) => m.includes('supersedes unknown record')));
});

test('the real data file is valid', () => {
  const data = JSON.parse(readFileSync(new URL('../data/events.json', import.meta.url), 'utf8'));
  const realCpi = JSON.parse(readFileSync(new URL('../data/cpi-bc.json', import.meta.url), 'utf8'));
  assert.deepEqual(validate(data, regions, realCpi), []);
});

test('money formatting', () => {
  assert.equal(formatCAD(675e6), '$675M');
  assert.equal(formatCAD(1.234e9), '$1.23B');
  assert.equal(formatCAD(48.53e6), '$48.5M');
  assert.equal(formatCAD(null), null);
});

test('events.json uses the standard layout (so automated pull requests show only real changes)', () => {
  const text = readFileSync(new URL('../data/events.json', import.meta.url), 'utf8');
  assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`,
    'Reformat with: node -e "const f=\'data/events.json\',fs=require(\'fs\');fs.writeFileSync(f,JSON.stringify(JSON.parse(fs.readFileSync(f,\'utf8\')),null,2)+\'\n\')"');
});

test('a cost record can carry its own hazard; totals split by hazard', () => {
  const e = { ...event([rec({ id: 'i1', type: 'insured', amount_cad: 100e6, status: 'final' }), rec({ id: 'p1', type: 'public', amount_cad: 40e6, status: 'final', hazard: 'wildfire' })]), hazard: 'extreme_heat' };
  const h = hazardTotals(e, cpi);
  assert.equal(h.extreme_heat.nominal, 100e6);
  assert.equal(h.wildfire.nominal, 40e6);
  assert.ok(validate({ updated: '2026-12-01', events: [{ ...e, costs: [rec({ id: 'x1', type: 'insured', hazard: 'meteor' })] }] }, regions, cpi).some((m) => m.includes('hazard must be')));
});

test('a wildfire season card is listed above the other events of its year', () => {
  const ev = (id, start) => ({ id, start });
  const list = [
    ev('2025-07-wildfire-season', '2025-07'), ev('2026-08-bald-range-wildfire', '2026-08'),
    ev('2026-07-wildfire-season', '2026-07'), ev('2026-07-bradley-creek-wildfire', '2026-07'),
    ev('2026-01-floods', '2026-01'), ev('2025-11-floods', '2025-11'),
  ].sort(newestFirst);
  assert.deepEqual(list.map((e) => e.id), [
    '2026-07-wildfire-season', '2026-08-bald-range-wildfire', '2026-07-bradley-creek-wildfire',
    '2026-01-floods', '2025-07-wildfire-season', '2025-11-floods',
  ]);
});

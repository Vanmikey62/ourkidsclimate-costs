// Evacuation orders and alerts: de-duplication, CSV, grouping and card links.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dedupeEvac, evacCsv, parseEvacCsv, evacRecord } from '../src/lib/evac-areas.js';
import { prepareArea, groupAreas, linkEvents, buildEvacuations, areaDistrict } from '../src/lib/evacuations.js';
import { validate } from '../src/lib/core.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const regions = JSON.parse(read('data/regions.json'));
const events = JSON.parse(read('data/events.json')).events;

const area = (o) => ({
  EMRG_OAAH_SYSID: 1, EVENT_TYPE: 'Flood', EVENT_NUMBER: null, EVENT_NAME: 'Test', ORDER_ALERT_NAME: 'Area', ORDER_ALERT_STATUS: 'All Clear',
  ISSUING_AGENCY: 'Fraser Valley Regional District', MUNICIPALITY: null, REGIONAL_DISTRICT_CODE: 'FVRD', EVENT_START_DATE: null,
  START_ORDER_DATE: null, START_ALERT_DATE: null, START_TACTICAL_EVACUATION_DATE: null, ALL_CLEAR_DATE: null,
  MULTI_SOURCED_POPULATION: 10, MULTI_SOURCED_HOMES: 4, ...o,
});

test('exact duplicates are dropped, keeping the lowest SYSID', () => {
  const a = area({ EMRG_OAAH_SYSID: 9, START_ORDER_DATE: '2021-11-15' });
  const kept = dedupeEvac([a, { ...a, EMRG_OAAH_SYSID: 3 }, { ...a, EMRG_OAAH_SYSID: 4, MULTI_SOURCED_POPULATION: 11 }]);
  assert.deepEqual(kept.map((r) => r.EMRG_OAAH_SYSID), [3, 4]);
});

test('the CSV reads back exactly, including commas and quotes', () => {
  const rows = [area({ EVENT_NAME: 'Road "A", units 8-12', START_ORDER_DATE: '2021-11-15' }), area({ EMRG_OAAH_SYSID: 2, MULTI_SOURCED_HOMES: null })];
  assert.deepEqual(parseEvacCsv(evacCsv(rows)), rows);
});

test('WFS values are normalized', () => {
  const r = evacRecord({ EMRG_OAAH_SYSID: '5', START_ORDER_DATE: '2021-11-15Z', EVENT_NAME: '  Zurich   Drive ', MULTI_SOURCED_POPULATION: '16' });
  assert.equal(r.START_ORDER_DATE, '2021-11-15');
  assert.equal(r.EVENT_NAME, 'Zurich Drive');
  assert.equal(r.MULTI_SOURCED_POPULATION, 16);
  assert.equal(r.ALL_CLEAR_DATE, null);
});

test('order vs alert only, first date and bad all-clear dates', () => {
  const o = prepareArea(area({ START_ALERT_DATE: '2021-11-14', START_TACTICAL_EVACUATION_DATE: '2021-11-15', ALL_CLEAR_DATE: '2021-12-01' }));
  assert.equal(o.order, true);
  assert.equal(o.first, '2021-11-14');
  assert.equal(o.allClear, '2021-12-01');
  const a = prepareArea(area({ START_ALERT_DATE: '2021-11-14', ALL_CLEAR_DATE: '2021-11-01' }));
  assert.equal(a.order, false);
  assert.equal(a.allClear, null, 'all-clear before the start is ignored');
  assert.equal(prepareArea(area({ START_ORDER_DATE: '2021-11-14', ALL_CLEAR_DATE: '2023-01-02' })).allClear, null, 'years late is ignored');
  assert.equal(prepareArea(area({ START_ORDER_DATE: '2019-02-15', START_ALERT_DATE: '2015-02-15' })).first, '2019-02-15', 'pre-2017 typo ignored');
});

test('2017 records with no district code use the issuing agency', () => {
  assert.equal(areaDistrict(area({ REGIONAL_DISTRICT_CODE: null, ISSUING_AGENCY: 'Cariboo Regional District' })), 'Cariboo');
  assert.equal(areaDistrict(area({ REGIONAL_DISTRICT_CODE: null, ISSUING_AGENCY: 'Thompson Nicola Regional District' })), 'Thompson-Nicola');
  assert.equal(areaDistrict(area({ REGIONAL_DISTRICT_CODE: null, ISSUING_AGENCY: 'Village of Clinton' })), null);
});

test('floods split after a 21-day gap; fires group by season', () => {
  const areas = [
    area({ EMRG_OAAH_SYSID: 1, START_ORDER_DATE: '2021-11-14' }),
    area({ EMRG_OAAH_SYSID: 2, EVENT_TYPE: 'Landslide', START_ORDER_DATE: '2021-11-30' }),
    area({ EMRG_OAAH_SYSID: 3, START_ORDER_DATE: '2022-01-10' }),
    area({ EMRG_OAAH_SYSID: 4, EVENT_TYPE: 'Fire', EVENT_NUMBER: 'K1', START_ORDER_DATE: '2021-04-01' }),
    area({ EMRG_OAAH_SYSID: 5, EVENT_TYPE: 'Fire', EVENT_NUMBER: 'K2', START_ALERT_DATE: '2021-09-30' }),
  ].map(prepareArea);
  const groups = groupAreas(areas);
  assert.deepEqual(groups.map((g) => [g.key, g.areas.length]).sort(), [['flood-2021-11-14', 2], ['flood-2022-01-10', 1], ['wildfire-2021', 2]]);
});

test('a fire shown on its own card is left out of the season card', () => {
  const areas = [
    area({ EMRG_OAAH_SYSID: 1, EVENT_TYPE: 'Fire', EVENT_NUMBER: 'K61884', START_ORDER_DATE: '2021-08-01', MULTI_SOURCED_POPULATION: 100 }),
    area({ EMRG_OAAH_SYSID: 2, EVENT_TYPE: 'Fire', EVENT_NUMBER: 'K20000', START_ORDER_DATE: '2021-07-01', MULTI_SOURCED_POPULATION: 7 }),
  ].map(prepareArea);
  const cards = [
    { id: '2021-07-wildfire-season', title: 'Season', hazard: 'wildfire', start: '2021-07', end: '2021-09' },
    { id: '2021-08-white-rock-lake-wildfire', title: 'White Rock Lake', hazard: 'wildfire', start: '2021-08', end: null, evacuation_fires: ['K61884'] },
  ];
  const links = linkEvents(cards, groupAreas(areas));
  assert.deepEqual(links['2021-08-white-rock-lake-wildfire'].areas.map((a) => a.people), [100]);
  assert.deepEqual(links['2021-07-wildfire-season'].areas.map((a) => a.people), [7]);
  assert.equal(links['2021-07-wildfire-season'].fires_elsewhere[0].id, '2021-08-white-rock-lake-wildfire');
});

test('the real data reproduces the handoff check figures', () => {
  const r = buildEvacuations(parseEvacCsv(read('data/evacuation-areas.csv')), events, regions.regions);
  // People and homes in order areas by year (DataBC, checked 2026-12-04). Later years still change.
  for (const [y, people, homes] of [['2017', 40268, 20880], ['2018', 9029, 5652], ['2019', 0, 6], ['2020', 2786, 1633], ['2021', 58285, 25966]]) {
    assert.deepEqual([r.years[y].people, r.years[y].homes], [people, homes], `year ${y}`);
  }
  const ar = r.events['2021-11-atmospheric-river'];
  assert.deepEqual([ar.order_areas, ar.people_order, ar.homes_order, ar.alert_only_areas, ar.people_alert_only, ar.districts.length], [145, 28347, 10482, 63, 17776, 12]);
  assert.ok(r.total.people_order > 190000);
  assert.ok(!Object.keys(r.years).some((y) => y < '2017'));
});

test('the validator checks evacuation_fires', () => {
  const e = { ...events[0], evacuation_fires: ['K61884', 'bad'] };
  const errs = validate({ events: [e] }, regions, { base_year: 2025, values: {} });
  assert.ok(errs.some((m) => m.includes('evacuation_fires')));
});

test('evacuation_window keeps a flood card to its own dates', () => {
  const areas = [
    area({ EMRG_OAAH_SYSID: 1, START_ORDER_DATE: '2026-11-10', MULTI_SOURCED_POPULATION: 50 }),
    area({ EMRG_OAAH_SYSID: 2, START_ORDER_DATE: '2026-11-24', MULTI_SOURCED_POPULATION: 9 }),
    area({ EMRG_OAAH_SYSID: 3, START_ORDER_DATE: '2026-12-10', MULTI_SOURCED_POPULATION: 3 }),
  ].map(prepareArea);
  const cards = [
    { id: '2026-11-floods', title: 'Nov', hazard: 'flood', start: '2026-11', end: '2026-11', evacuation_window: ['2026-11-01', '2026-11-30'] },
    { id: '2026-12-flood', title: 'Dec', hazard: 'flood', start: '2026-12', end: '2026-12', evacuation_window: ['2026-12-08', '2026-12-31'] },
    { id: '2026-12-other', title: 'No window', hazard: 'flood', start: '2026-12', end: '2026-12' },
    { id: '2026-12-none', title: 'Nothing in window', hazard: 'flood', start: '2026-12', end: '2026-12', evacuation_window: ['2026-12-20', '2026-12-31'] },
  ];
  const links = linkEvents(cards, groupAreas(areas));
  assert.deepEqual(links['2026-11-floods'].areas.map((a) => a.people), [50, 9]);
  assert.deepEqual(links['2026-12-flood'].areas.map((a) => a.people), [3]);
  assert.deepEqual(links['2026-12-other'].areas.map((a) => a.people), [50, 9, 3]);
  assert.equal(links['2026-12-none'], undefined);
});

test('the validator checks evacuation_window', () => {
  for (const w of [['2026-12-31', '2026-12-01'], ['2026-12'], 'x']) {
    const errs = validate({ events: [{ ...events[0], evacuation_window: w }] }, regions, { base_year: 2025, values: {} });
    assert.ok(errs.some((m) => m.includes('evacuation_window')), JSON.stringify(w));
  }
});

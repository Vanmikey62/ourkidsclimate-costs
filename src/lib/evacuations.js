// Evacuation orders and alerts, from data/evacuation-areas.csv (B.C. Historical Orders and
// Alerts, summer 2017 onward). Groups areas into events and links the groups to event cards.
//
// The people and homes figures are per-area estimates from the source. Areas overlap and orders
// are reissued, so a sum can count someone twice: the site calls them "people in areas placed
// under evacuation order", never evacuees.

export const EVAC_FIRST_YEAR = 2017;
const DAY = 86400000;
const GAP_DAYS = 21; // a new flood / landslide group starts after this many days with no new area
const MATCH_DAYS = 31; // how far a flood group may sit outside a card's months and still match

// Regional district codes used in the source (they vary between years) → district names as in
// data/regions.json.
export const DISTRICT_CODES = {
  FVRD: 'Fraser Valley', RDBN: 'Bulkley-Nechako', BNRD: 'Bulkley-Nechako', RDOS: 'Okanagan-Similkameen',
  RDNO: 'North Okanagan', NORD: 'North Okanagan', TNRD: 'Thompson-Nicola', SCRD: 'Sunshine Coast',
  CRD: 'Cariboo', CVRD: 'Cowichan Valley', CAPRD: 'Capital', SLRD: 'Squamish-Lillooet', PRRD: 'Peace River',
  NCRD: 'North Coast', RDN: 'Nanaimo', NRD: 'Nanaimo', RDEK: 'East Kootenay', RDCK: 'Central Kootenay',
  CKRD: 'Central Kootenay', RDCO: 'Central Okanagan', CORD: 'Central Okanagan', RDFFG: 'Fraser-Fort George',
  FFGRD: 'Fraser-Fort George', CSRD: 'Columbia Shuswap', CSHRD: 'Columbia Shuswap', RDCSH: 'Columbia Shuswap',
  RDKB: 'Kootenay Boundary', MVRD: 'Metro Vancouver', RDKS: 'Kitimat-Stikine', KSRD: 'Kitimat-Stikine',
  STRD: 'Strathcona', SRD: 'Stikine', StiRD: 'Stikine', UnSti: 'Stikine', CCRD: 'Central Coast', qRD: 'qathet',
  RDAC: 'Alberni-Clayoquot', CMXRD: 'Comox Valley', NRRM: 'Northern Rockies', RDMW: 'Mount Waddington',
};
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
const DISTRICT_NAMES = [...new Set(Object.values(DISTRICT_CODES))];

/** The district an area is in: its code, or for 2017 records (no code) the issuing agency's name. */
export function areaDistrict(a) {
  if (a.REGIONAL_DISTRICT_CODE) return DISTRICT_CODES[a.REGIONAL_DISTRICT_CODE] || null;
  const agency = norm(a.ISSUING_AGENCY);
  if (/^tnrd/.test(agency)) return 'Thompson-Nicola';
  return DISTRICT_NAMES.find((d) => agency.includes(norm(d)) && /regionaldistrict/.test(agency)) || null;
}

const HAZARD_OF_TYPE = { Fire: 'wildfire', Flood: 'flood', Landslide: 'landslide' };
// The records start in 2017; an earlier date is a typo (one sinkhole alert says 2015).
const minDate = (...ds) => ds.filter((d) => d && d >= `${EVAC_FIRST_YEAR}-01-01`).sort()[0] || null;
const ms = (d) => Date.parse(`${d}T00:00:00Z`);

/** One area with the values the site uses. */
export function prepareArea(a) {
  const first = minDate(a.START_ORDER_DATE, a.START_ALERT_DATE, a.START_TACTICAL_EVACUATION_DATE, a.EVENT_START_DATE);
  const order = Boolean(a.START_ORDER_DATE || a.START_TACTICAL_EVACUATION_DATE);
  // Some all-clear dates come before the start or years late: keep only those up to the end of
  // the following year.
  const ac = a.ALL_CLEAR_DATE;
  const allClear = ac && first && ac >= first && ac <= `${Number(first.slice(0, 4)) + 1}-12-31` ? ac : null;
  return {
    id: a.EMRG_OAAH_SYSID, type: a.EVENT_TYPE, hazard: HAZARD_OF_TYPE[a.EVENT_TYPE] || 'other',
    fire: a.EVENT_TYPE === 'Fire' ? a.EVENT_NUMBER : null, name: a.EVENT_NAME, first, order, allClear,
    people: a.MULTI_SOURCED_POPULATION || 0, homes: a.MULTI_SOURCED_HOMES || 0, district: areaDistrict(a),
  };
}

/** Totals for a set of areas. regionOf maps a district name to a map region key. */
export function summarize(areas, regionOf = () => null) {
  const s = {
    areas: areas.length, order_areas: 0, alert_only_areas: 0, people_order: 0, homes_order: 0,
    people_alert_only: 0, homes_alert_only: 0, first: null, last_all_clear: null, districts: [], fires: [], by_region: {},
  };
  const districts = new Set(), fires = new Set();
  for (const a of areas) {
    if (a.order) { s.order_areas++; s.people_order += a.people; s.homes_order += a.homes; }
    else { s.alert_only_areas++; s.people_alert_only += a.people; s.homes_alert_only += a.homes; }
    if (!s.first || a.first < s.first) s.first = a.first;
    if (a.allClear && (!s.last_all_clear || a.allClear > s.last_all_clear)) s.last_all_clear = a.allClear;
    if (a.district) districts.add(a.district);
    if (a.fire) fires.add(a.fire);
    if (a.order) {
      const r = (a.district && regionOf(a.district)) || 'unknown';
      const b = (s.by_region[r] ||= { people: 0, homes: 0 });
      b.people += a.people; b.homes += a.homes;
    }
  }
  s.districts = [...districts].sort();
  s.fires = [...fires].sort();
  return s;
}

/**
 * Groups areas into events: wildfires by fire season (year of the first date); floods and
 * landslides together, and other types on their own, by a new group after a 21-day gap.
 */
export function groupAreas(areas) {
  const groups = new Map();
  const add = (key, hazard, a) => {
    if (!groups.has(key)) groups.set(key, { key, hazard, areas: [] });
    groups.get(key).areas.push(a);
  };
  const dated = areas.filter((a) => a.first).sort((a, b) => a.first.localeCompare(b.first) || a.id - b.id);
  for (const a of dated.filter((x) => x.hazard === 'wildfire')) add(`wildfire-${a.first.slice(0, 4)}`, 'wildfire', a);
  for (const stream of [['flood', 'landslide'], ['other']]) {
    let key = null, last = null;
    for (const a of dated.filter((x) => stream.includes(x.hazard))) {
      if (!key || ms(a.first) - ms(last) > GAP_DAYS * DAY) key = `${stream[0]}-${a.first}`;
      last = a.first;
      add(key, stream[0], a);
    }
  }
  for (const g of groups.values()) {
    const types = new Set(g.areas.map((a) => a.type));
    if (g.hazard === 'flood' && !types.has('Flood')) g.hazard = 'landslide';
    g.types = [...types].sort();
    g.last_first = g.areas.reduce((m, a) => (a.first > m ? a.first : m), '');
    g.names = [...new Set(g.areas.map((a) => a.name).filter(Boolean))];
  }
  return [...groups.values()];
}

const monthStart = (ym) => ms(`${ym}-01`);
const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return Date.UTC(y, m, 1) - DAY; };

/**
 * Which areas belong on each event card:
 * - a card with evacuation_fires gets those fires' areas (in the card's year);
 * - a wildfire season card gets that year's wildfire group, minus fires shown on their own cards;
 * - a flood or landslide card gets the groups whose dates overlap its months (a month's leeway),
 *   or, when it has evacuation_window: [from, to], only the areas first ordered or alerted
 *   between those two dates (for cards a month's leeway would mix up with a nearby flood).
 * Returns { [eventId]: { areas, fires_elsewhere: [{ id, title }] } }.
 */
export function linkEvents(events, groups) {
  const out = {};
  const fireCards = events.filter((e) => (e.evacuation_fires || []).length);
  for (const e of fireCards) {
    const year = e.start.slice(0, 4), fires = new Set(e.evacuation_fires);
    const areas = groups.filter((g) => g.key === `wildfire-${year}`).flatMap((g) => g.areas).filter((a) => fires.has(a.fire));
    if (areas.length) out[e.id] = { areas, fires_elsewhere: [], groups: [`wildfire-${year}`] };
  }
  for (const e of events) {
    if (out[e.id] || e.hazard !== 'wildfire' || !/wildfire-season/.test(e.id)) continue;
    const year = e.start.slice(0, 4);
    const elsewhere = fireCards.filter((f) => f.start.slice(0, 4) === year && f.id !== e.id);
    const skip = new Set(elsewhere.flatMap((f) => f.evacuation_fires));
    const areas = groups.filter((g) => g.key === `wildfire-${year}`).flatMap((g) => g.areas).filter((a) => !skip.has(a.fire));
    if (areas.length) out[e.id] = { areas, fires_elsewhere: elsewhere.map((f) => ({ id: f.id, title: f.title })), groups: [`wildfire-${year}`] };
  }
  for (const e of events) {
    if (out[e.id] || !['flood', 'landslide'].includes(e.hazard)) continue;
    if (e.evacuation_window) {
      const [wf, wt] = e.evacuation_window;
      const inWindow = (a) => a.first >= wf && a.first <= wt;
      const hits = groups.filter((g) => ['flood', 'landslide'].includes(g.hazard) && g.areas.some(inWindow));
      if (hits.length) out[e.id] = { areas: hits.flatMap((g) => g.areas.filter(inWindow)), fires_elsewhere: [], groups: hits.map((g) => g.key) };
      continue;
    }
    const from = monthStart(e.start) - MATCH_DAYS * DAY, to = monthEnd(e.end || e.start) + MATCH_DAYS * DAY;
    const hits = groups.filter((g) => ['flood', 'landslide'].includes(g.hazard) && ms(g.areas[0].first) <= to && ms(g.last_first) >= from);
    if (hits.length) out[e.id] = { areas: hits.flatMap((g) => g.areas), fires_elsewhere: [], groups: hits.map((g) => g.key) };
  }
  return out;
}

/** Everything the site shows: totals, per-year figures by hazard, groups and per-card links. */
export function buildEvacuations(records, events, regions) {
  const regionOfDistrict = Object.fromEntries(regions.flatMap((r) => r.districts.map((d) => [d, r.key])));
  const regionOf = (d) => regionOfDistrict[d] || null;
  const areas = records.map(prepareArea).filter((a) => a.first);
  const groups = groupAreas(areas);
  const links = linkEvents(events, groups);
  const linkedGroups = new Set(Object.values(links).flatMap((l) => l.groups));
  const years = {};
  for (const a of areas.filter((x) => x.order)) {
    const y = a.first.slice(0, 4);
    const row = (years[y] ||= { people: 0, homes: 0, by_hazard: {}, by_region: {}, cells: {} });
    row.people += a.people; row.homes += a.homes;
    row.by_hazard[a.hazard] = (row.by_hazard[a.hazard] || 0) + a.people;
    const r = (a.district && regionOf(a.district)) || 'unknown';
    row.by_region[r] = (row.by_region[r] || 0) + a.people;
    // People by region and hazard, so the chart can follow the region filter.
    const cell = `${r}|${a.hazard}`;
    row.cells[cell] = (row.cells[cell] || 0) + a.people;
  }
  const total = summarize(areas, regionOf);
  return {
    total,
    years,
    // The latest order, alert or all-clear date in the records: how current the source is.
    data_through: areas.reduce((m, a) => [m, a.first, a.allClear || ''].sort().pop(), ''),
    groups: groups.map((g) => ({ key: g.key, hazard: g.hazard, types: g.types, names: g.names.slice(0, 5), linked: linkedGroups.has(g.key), ...summarize(g.areas, regionOf) })),
    events: Object.fromEntries(Object.entries(links).map(([id, l]) => [id, { ...summarize(l.areas, regionOf), fires_elsewhere: l.fires_elsewhere, groups: l.groups }])),
  };
}

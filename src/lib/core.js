// Shared, dependency-free logic used by the pages and by scripts/validate.mjs.
// Keep this file plain JavaScript so Node can run it without Astro.

// Hazard colours: a fixed categorical order, checked for colour-blind separation as listed
// (adjacent pairs matter, because the chart stacks them in this order). Keep the order.
export const HAZARDS = {
  wildfire: { name: 'Wildfire', color: '#eb6834' },
  flood: { name: 'Flood', color: '#2a78d6' },
  extreme_heat: { name: 'Extreme heat', color: '#e34948' },
  windstorm: { name: 'Windstorm', color: '#6250d6' },
  drought: { name: 'Drought', color: '#eda100' },
  winter_storm: { name: 'Winter storm', color: '#1baf7a' },
  landslide: { name: 'Landslide', color: '#008300' },
  hail: { name: 'Hail', color: '#e87ba4' },
};

export const COMPLETENESS = {
  complete: 'Complete',
  partial: 'Partial',
  event_only: 'Event only',
  to_verify: 'To verify',
};

export const COST_TYPES = { insured: 'Insured', public: 'Government / uninsured' };
export const COST_STATUS = {
  preliminary: 'Preliminary',
  revised: 'Revised',
  final: 'Final',
  to_verify: 'To verify',
};
export const MEDIA_KINDS = { at_the_time: 'At the time', looking_back: 'Looking back' };

const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const SLUG = /^\d{4}-[a-z0-9-]+$/;
const isUrl = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);
const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;

/** A whole-season card (e.g. "2023-04-wildfire-season"), as opposed to a single event. */
export const isSeasonCard = (e) => /-wildfire-season$/.test(e.id);

/**
 * List order, newest first. A wildfire season card comes before every other event that
 * started in the same year, so each season is listed above its single fires.
 */
export function newestFirst(a, b) {
  const key = (e) => (isSeasonCard(e) ? `${e.start.slice(0, 4)}-99` : e.start);
  return key(b).localeCompare(key(a)) || a.id.localeCompare(b.id);
}

/** Cost records that no other record supersedes. */
export function activeCosts(event) {
  const replaced = new Set(event.costs.map((c) => c.supersedes).filter(Boolean));
  return event.costs.filter((c) => !replaced.has(c.id));
}

/** Latest year in the CPI table. */
const latestCpiYear = (cpi) => Math.max(...Object.keys(cpi.values || {}).map(Number));

/**
 * CPI value for a year. A year newer than the table (a figure from early in a year whose
 * monthly index isn't out yet) uses the latest value, so it is shown about as reported.
 */
export function cpiFor(year, cpi) {
  if (cpi.values[year] != null) return cpi.values[year];
  return year > latestCpiYear(cpi) ? cpi.values[latestCpiYear(cpi)] ?? null : null;
}

/** True when base_year and every dollar_year that carries an amount have a CPI value. */
export function cpiReady(events, cpi) {
  if (!cpi.base_year || cpi.values[cpi.base_year] == null) return false;
  return events.every((e) =>
    e.costs.every((c) => c.amount_cad == null || cpiFor(c.dollar_year, cpi) != null));
}

/** Amount restated in base-year dollars (null when it can't be). */
export function toReal(amount, dollarYear, cpi) {
  if (amount == null) return null;
  const from = cpiFor(dollarYear, cpi);
  const to = cpi.values[cpi.base_year];
  if (from == null || to == null) return null;
  return Math.round((amount * to) / from);
}

/**
 * Per-type totals for one event, counting each figure once:
 * only active (not superseded) records with in_total !== false and a checked amount.
 */
export function eventTotals(event, cpi) {
  const out = {};
  for (const type of Object.keys(COST_TYPES)) {
    const recs = activeCosts(event).filter((c) => c.type === type && c.in_total !== false && c.amount_cad != null);
    if (recs.length === 0) { out[type] = { nominal: null, real: null }; continue; }
    const nominal = recs.reduce((s, c) => s + c.amount_cad, 0);
    const reals = recs.map((c) => toReal(c.amount_cad, c.dollar_year, cpi));
    out[type] = { nominal, real: reals.some((r) => r == null) ? null : reals.reduce((s, r) => s + r, 0) };
  }
  return out;
}

/** A B.C. Wildfire Service firefighting (suppression) cost record. */
export const isFirefighting = (c) => /wildfire suppression/i.test(c.program || '');

/** Chart-only slice for firefighting; checked for colour separation next to wildfire orange. */
export const FIREFIGHTING = { key: 'wildfire_firefighting', name: 'Wildfire firefighting', color: '#a8431b' };

/**
 * Totals split by hazard. A cost record may name its own hazard (for example the Lytton
 * fire's costs inside the 2021 heat dome event); otherwise it takes the event's.
 */
export function hazardTotals(event, cpi) {
  // Firefighting (wildfire suppression) is its own slice, so the chart can show it apart from payouts.
  const key = (c) => (isFirefighting(c) ? 'wildfire_firefighting' : c.hazard || event.hazard);
  const keys = [...new Set(event.costs.map(key))];
  return Object.fromEntries(keys.map((h) => {
    const t = eventTotals({ ...event, costs: event.costs.filter((c) => key(c) === h) }, cpi);
    const sum = (k) => (t.insured[k] == null && t.public[k] == null ? null : (t.insured[k] || 0) + (t.public[k] || 0));
    return [h, { nominal: sum('nominal'), real: sum('real') }];
  }));
}

/** "$1.2B", "$675M", "$48.5M", "$850K". */
export function formatCAD(n) {
  if (n == null) return null;
  const abs = Math.abs(n);
  const fmt = (v, unit) => {
    const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
    return `$${Number(v.toFixed(digits)).toLocaleString('en-CA')}${unit}`;
  };
  if (abs >= 1e9) return fmt(n / 1e9, 'B');
  if (abs >= 1e6) return fmt(n / 1e6, 'M');
  if (abs >= 1e3) return fmt(n / 1e3, 'K');
  return `$${n.toLocaleString('en-CA')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatYM(ym) {
  if (!ym) return '';
  const [y, m] = ym.split('-');
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

/** Returns a list of human-readable problems; empty means valid. */
export function validate(data, regionsFile, cpi) {
  const errs = [];
  const regionKeys = new Set(regionsFile.regions.map((r) => r.key));
  if (!Array.isArray(data.events)) return ['events.json: "events" must be an array'];
  if (!YMD.test(data.updated || '')) errs.push('events.json: "updated" must be YYYY-MM-DD');

  const ids = new Set();
  data.events.forEach((e, i) => {
    const at = `event ${e.id || `#${i}`}`;
    const err = (msg) => errs.push(`${at}: ${msg}`);
    if (!SLUG.test(e.id || '')) err('id must look like "2021-11-short-name"');
    if (ids.has(e.id)) err('duplicate id');
    ids.add(e.id);
    if (!nonEmpty(e.title)) err('title is required');
    if (!HAZARDS[e.hazard]) err(`hazard must be one of ${Object.keys(HAZARDS).join(', ')}`);
    if (!YM.test(e.start || '')) err('start must be YYYY-MM');
    if (e.end != null && !YM.test(e.end)) err('end must be YYYY-MM or null');
    if (e.end && e.start && e.end < e.start) err('end is before start');
    if (e.start && Number(e.start.slice(0, 4)) < 2000) err('events before 2000 are out of scope');
    if (e.start && !e.id.startsWith(e.start.slice(0, 4))) err('id should start with the start year');
    if (!nonEmpty(e.when)) err('when (display date) is required');
    if (!Array.isArray(e.regions) || e.regions.length === 0) err('at least one region is required');
    (e.regions || []).forEach((r) => { if (!regionKeys.has(r)) err(`unknown region "${r}" (see data/regions.json)`); });
    if (!COMPLETENESS[e.completeness]) err(`completeness must be one of ${Object.keys(COMPLETENESS).join(', ')}`);
    if (!nonEmpty(e.summary)) err('summary is required');
    // Optional: B.C. Wildfire Service fire numbers whose evacuation orders belong on this card
    // (src/lib/evacuations.js). The season card then leaves those fires out.
    if (e.evacuation_fires != null) {
      if (!Array.isArray(e.evacuation_fires) || e.evacuation_fires.some((f) => !/^[A-Z]\d{5,6}$/.test(f))) err('evacuation_fires must be a list of fire numbers like "K61884"');
    }
    // Optional, flood and landslide cards: [from, to] dates; only evacuation areas first ordered or
    // alerted in that window belong on the card (instead of its months with a month's leeway).
    if (e.evacuation_window != null) {
      const w = e.evacuation_window, D = /^\d{4}-\d{2}-\d{2}$/;
      if (!Array.isArray(w) || w.length !== 2 || !w.every((d) => D.test(d)) || w[0] > w[1]) err('evacuation_window must be ["YYYY-MM-DD", "YYYY-MM-DD"], from before to');
    }

    const costIds = new Set();
    (e.costs || []).forEach((c) => {
      const cat = `cost ${c.id}`;
      if (!nonEmpty(c.id)) err('cost record without id');
      if (costIds.has(c.id)) err(`${cat}: duplicate id`);
      costIds.add(c.id);
      if (!COST_TYPES[c.type]) err(`${cat}: type must be insured or public`);
      if (c.hazard != null && !HAZARDS[c.hazard]) err(`${cat}: hazard must be one of ${Object.keys(HAZARDS).join(', ')} (or left out to use the event's)`);
      if (!COST_STATUS[c.status]) err(`${cat}: status must be one of ${Object.keys(COST_STATUS).join(', ')}`);
      if (!Number.isInteger(c.dollar_year)) err(`${cat}: dollar_year must be a year`);
      if (c.amount_cad != null) {
        if (!Number.isFinite(c.amount_cad) || c.amount_cad < 0) err(`${cat}: amount_cad must be a positive number or null`);
        if (c.status === 'to_verify') err(`${cat}: a figure with an amount can't be "to_verify"; set preliminary, revised or final`);
        if (!isUrl(c.source_url)) err(`${cat}: a figure needs an https source_url`);
        if (!nonEmpty(c.source_org)) err(`${cat}: a figure needs a source_org`);
        if (!YMD.test(c.as_of || '')) err(`${cat}: a figure needs as_of (YYYY-MM-DD, the date the source published it)`);
        if (cpi.base_year && cpiFor(c.dollar_year, cpi) == null) err(`${cat}: no CPI value for ${c.dollar_year} in data/cpi-bc.json`);
      }
      if (c.source_url != null && !isUrl(c.source_url)) err(`${cat}: source_url must be https`);
    });
    (e.costs || []).forEach((c) => {
      if (c.supersedes == null) return;
      const prev = e.costs.find((p) => p.id === c.supersedes);
      if (!prev) err(`cost ${c.id}: supersedes unknown record "${c.supersedes}"`);
      else if (prev.type !== c.type) err(`cost ${c.id}: supersedes a record of a different type`);
    });

    (e.sources || []).forEach((s) => {
      if (!nonEmpty(s.label)) err('source without label');
      if (s.url != null && !isUrl(s.url)) err(`source "${s.label}": url must be https or null`);
    });
    if (e.attribution && !isUrl(e.attribution.url)) err('attribution.url must be https');

    if (e.image) {
      const im = e.image;
      if (!/^\/img\/[\w./-]+\.(jpe?g|png|webp)$/.test(im.file || '')) err('image.file must be a path under /img/');
      if (!nonEmpty(im.alt)) err('image.alt is required');
      if (!nonEmpty(im.credit)) err('image.credit is required');
      if (!nonEmpty(im.licence)) err('image.licence is required');
      if (/^CC BY/.test(im.licence || '') && (!isUrl(im.licence_url) || !isUrl(im.source_url))) {
        err('Creative Commons images need licence_url and source_url');
      }
    }

    (e.media || []).forEach((m) => {
      if (!nonEmpty(m.outlet) || !nonEmpty(m.headline)) err('media item needs outlet and headline');
      if (!YM.test(m.date || '')) err(`media "${m.headline}": date must be YYYY-MM`);
      if (!MEDIA_KINDS[m.kind]) err(`media "${m.headline}": kind must be at_the_time or looking_back`);
      if (!isUrl(m.url)) err(`media "${m.headline}": url must be https`);
    });
  });
  return errs;
}

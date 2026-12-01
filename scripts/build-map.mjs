// Builds src/data/bc-map.json, the official regional district map, from B.C. open data:
// "Regional Districts - Legally Defined Administrative Areas of BC" plus the Northern Rockies
// Regional Municipality (from the municipalities layer), clipped to land with the Freshwater
// Atlas watershed groups, all from the B.C. Data Catalogue
// (Open Government Licence - British Columbia). Run when boundaries change:
//   node scripts/build-map.mjs
// The output is committed, so site builds don't need the network.
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import mapshaper from 'mapshaper';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const regions = JSON.parse(readFileSync(join(root, 'data/regions.json'), 'utf8')).regions;
const WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json&srsName=EPSG:3005';
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return r.json();
};

const rd = await get(`${WFS}&typeName=pub:WHSE_LEGAL_ADMIN_BOUNDARIES.ABMS_REGIONAL_DISTRICTS_SP&propertyName=ADMIN_AREA_NAME,SHAPE`);
// Legal boundaries run out into the ocean, so clip them to land: the Freshwater Atlas
// watershed groups together cover B.C.'s land and follow the coastline.
const land = await get(`${WFS}&typeName=pub:WHSE_BASEMAPPING.FWA_WATERSHED_GROUPS_POLY&propertyName=WATERSHED_GROUP_CODE,GEOMETRY`);
const nr = await get(`${WFS}&typeName=pub:WHSE_LEGAL_ADMIN_BOUNDARIES.ABMS_MUNICIPALITIES_SP&propertyName=ADMIN_AREA_NAME,SHAPE&CQL_FILTER=${encodeURIComponent("ADMIN_AREA_NAME = 'Northern Rockies Regional Municipality'")}`);

// "Regional District of Central Okanagan" -> "Central Okanagan", matching data/regions.json.
const short = (n) => n.replace(/^Regional District of /, '').replace(/ Regional (District|Municipality)$/, '').replace(/ Region \(Unincorporated\)$/, '');
const regionOf = Object.fromEntries(regions.flatMap((r) => r.districts.map((d) => [d, r.key])));
const features = [...rd.features, ...nr.features].map((f) => {
  const district = short(f.properties.ADMIN_AREA_NAME);
  if (!regionOf[district]) throw new Error(`No region in data/regions.json for "${district}"`);
  return { type: 'Feature', geometry: f.geometry, properties: { district, region: regionOf[district] } };
});
const missing = Object.keys(regionOf).filter((d) => !features.some((f) => f.properties.district === d));
if (missing.length) throw new Error(`Not in the open data: ${missing.join(', ')}`);

// Clip to land, drop small islands, simplify with shared borders kept, then make region outlines and label points.
const input = { 'in.json': { type: 'FeatureCollection', features }, 'land.json': land };
const out = await mapshaper.applyCommands(
  `-i land.json name=land -dissolve target=land -i in.json name=d -clip target=d land -filter-islands target=d min-area=40000000 -simplify target=d planar interval=1800 weighted keep-shapes -clean
   -filter-slivers min-area=20000000
   -dissolve region + name=r
   -points inner + name=p target=r
   -o d.json target=d format=geojson precision=10
   -o r.json target=r format=geojson precision=10
   -o p.json target=p format=geojson precision=10`, input);
const [d, r, p] = ['d.json', 'r.json', 'p.json'].map((k) => JSON.parse(out[k]));

// Project BC Albers metres onto a 600-wide SVG (y flipped).
const xs = []; const ys = [];
const walk = (g, fn) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach((poly) => poly.forEach((ring) => ring.forEach(fn)));
d.features.forEach((f) => walk(f.geometry, ([x, y]) => { xs.push(x); ys.push(y); }));
const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
const W = 600; const k = W / (maxX - minX); const H = Math.round((maxY - minY) * k);
const pt = ([x, y]) => `${((x - minX) * k).toFixed(1)},${((maxY - y) * k).toFixed(1)}`;
const path = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
  .map((poly) => poly.map((ring) => `M${ring.slice(0, -1).map(pt).join('L')}Z`).join('')).join('');

const map = {
  source: 'B.C. Data Catalogue: Regional Districts - Legally Defined Administrative Areas of BC; Municipalities - Legally Defined Administrative Areas of BC (Northern Rockies); Freshwater Atlas Watershed Groups (coastline). Open Government Licence - British Columbia.',
  built: new Date().toISOString().slice(0, 10),
  width: W,
  height: H,
  districts: d.features.map((f) => ({ name: f.properties.district, region: f.properties.region, d: path(f.geometry) }))
    .sort((a, b) => a.name.localeCompare(b.name)),
  regions: r.features.map((f) => {
    const lp = p.features.find((q) => q.properties.region === f.properties.region).geometry.coordinates;
    const [lx, ly] = pt(lp).split(',').map(Number);
    return { key: f.properties.region, d: path(f.geometry), label: [lx, ly] };
  }),
};
writeFileSync(join(root, 'src/data/bc-map.json'), `${JSON.stringify(map)}\n`);
const kb = Math.round(JSON.stringify(map).length / 1024);
console.log(`Wrote src/data/bc-map.json: ${map.districts.length} districts, ${map.regions.length} regions, ${W}x${H}, ${kb} KB`);

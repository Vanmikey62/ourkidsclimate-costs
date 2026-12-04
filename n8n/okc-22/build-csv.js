// OKC-22 "Build CSV" Code node. The functions above this line come from src/lib/evac-areas.js.
// Input: one item per WFS page (the "Get orders and alerts" responses).
const pages = $input.all().map((i) => i.json);
const sizes = pages.map((p) => (p.features || []).length);
if (sizes[sizes.length - 1] >= 5000) throw new Error(`The last page is full (${sizes.join(', ')} records): add a page in build-okc-22.mjs.`);
const records = pages.flatMap((p) => (p.features || []).map((f) => evacRecord(f.properties || {})));
const expected = pages[0] && pages[0].numberMatched;
if (expected && records.length !== expected) throw new Error(`Got ${records.length} records but the service says ${expected}.`);
// A sudden drop means the service is broken, not that the history shrank: keep last week's file.
if (records.length < 5000) throw new Error(`Only ${records.length} records came back (over 7,000 expected).`);
const kept = dedupeEvac(records);
const csv = evacCsv(kept);
return [{ json: { csv, b64: Buffer.from(csv, 'utf8').toString('base64'), areas: kept.length, records: records.length } }];

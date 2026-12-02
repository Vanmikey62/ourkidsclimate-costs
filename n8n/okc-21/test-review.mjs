// Local test for the OKC-21 Code nodes: builds a sample OKC-20 proposal from the real data,
// renders the review page, then submits keep / reject / edit decisions and checks the result.
// Usage: node n8n/okc-21/test-review.mjs   (writes n8n/okc-21/sample-review.html for a look)
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { codeOf } from '../build-okc-21.mjs';

const repo = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const mainText = repo('data/events.json');
const main = JSON.parse(mainText);
const TOKEN = 'a'.repeat(32);

// Sample proposal: one new event with a figure, story and source; one cost revision and
// one story on an existing event.
const branch = JSON.parse(mainText);
branch.events.push({
  id: '2026-07-test-creek-wildfire', title: 'Test Creek wildfire', hazard: 'wildfire', start: '2026-07', end: '2026-08', when: 'July – August 2026',
  regions: ['central-okanagan'], places: ['West Kelowna'], completeness: 'partial', summary: 'A wildfire destroyed homes near West Kelowna.',
  costs: [
    { id: 'insured-1', type: 'insured', program: 'IBC / CatIQ', amount_cad: 300000000, dollar_year: 2026, status: 'preliminary', as_of: '2026-11-30', source_org: 'Insurance Bureau of Canada', source_url: 'https://www.ibc.ca/news/x', supersedes: null, in_total: true, note: 'More than $300 million' },
    { id: 'public-1', type: 'public', program: null, amount_cad: null, dollar_year: 2026, status: 'to_verify', as_of: null, source_org: null, source_url: null, supersedes: null, in_total: true, note: 'No figure found yet' },
  ],
  sources: [{ label: 'IBC release', url: 'https://www.ibc.ca/news/x' }], attribution: null, image: null, media_note: null,
  media: [{ outlet: 'Castanet', date: '2026-08', kind: 'at_the_time', url: 'https://www.castanet.net/x', headline: 'Fire <b>grows</b> near West Kelowna' }],
});
const ar = branch.events.find((e) => e.id === '2021-11-atmospheric-river');
const arPublic = ar.costs.find((c) => c.type === 'public' && c.amount_cad == null);
ar.costs.push({ id: 'public-9', type: 'public', program: 'B.C. DFA', amount_cad: 1000000000, dollar_year: 2021, status: 'preliminary', as_of: '2026-12-01', source_org: 'B.C. Gov News', source_url: 'https://news.gov.bc.ca/x', supersedes: arPublic.id, in_total: true, note: null });
ar.media.push({ outlet: 'CBC News', date: '2026-11', kind: 'looking_back', url: 'https://www.cbc.ca/x', headline: 'Five years on' });
const branchText = `${JSON.stringify(branch, null, 2)}\n`;

const pr = { number: 7, title: 'Weekly watcher 2026-12-07: 1 new event, 1 update', state: 'open', merged_at: null, html_url: 'https://github.com/x/pull/7', head: { ref: 'okc-20/2026-12-07-0700' }, body: `x\n<!-- okc20-token-sha256 ${createHash('sha256').update(TOKEN).digest('hex')} -->` };
const now = { setZone: () => ({ toFormat: () => '2026-12-07' }) };

function run(file, nodes) {
  const $ = (n) => ({ first: () => ({ json: nodes[n] }) });
  return new Function('$', '$now', '$input', 'Buffer', `return (() => {\n${codeOf(file)}\n})();`)($, now, { first: () => ({ json: {} }) }, Buffer)[0].json;
}
const page = (query, p = pr) => run('review-page.js', { 'Open review page': { query }, 'Get pull request': p, 'Get main events': { data: mainText }, 'Get proposed events': { data: branchText } });
const submit = (body, p = pr) => run('apply-decisions.js', {
  'Submit decisions': { body: { pr: '7', t: TOKEN, ...body } }, 'Get pull request (form)': p,
  'Get main events (form)': { sha: 'abc', content: Buffer.from(mainText).toString('base64') },
  'Get proposed events (form)': { data: branchText }, 'Get CPI': { data: repo('data/cpi-bc.json') },
});
const after = (r) => JSON.parse(Buffer.from(r.content, 'base64').toString('utf8'));

// Review page
const html = page({ pr: '7', t: TOKEN, mode: 'approve' }).html;
writeFileSync(new URL('./sample-review.html', import.meta.url), html);
for (const k of ['event|2026-07-test-creek-wildfire', 'cost|2026-07-test-creek-wildfire|insured-1', 'media|2026-07-test-creek-wildfire|0', 'source|2026-07-test-creek-wildfire|0', 'cost|2021-11-atmospheric-river|public-9']) {
  assert.ok(html.includes(`name="d|${k}"`), `review page lists ${k}`);
}
assert.ok(!html.includes('public-1" value'), 'new-event placeholder not listed');
assert.ok(html.includes('Fire &lt;b&gt;grows'), 'text is escaped');
assert.ok(html.includes('Publish all 6 changes'), 'approve mode shows the publish-all button');
assert.ok(!page({ pr: '7', t: TOKEN }).html.includes('Publish all'), 'decline mode has no publish-all button');
assert.ok(page({ pr: '7', t: 'b'.repeat(32) }).html.includes('not valid'), 'wrong token refused');
assert.ok(page({ pr: '7', t: createHash('sha256').update(TOKEN).digest('hex') }).html.includes('not valid'), 'the hash in the PR is not itself a key');
assert.ok(page({ pr: '7', t: TOKEN }, { ...pr, body: `x\n<!-- okc20-token ${TOKEN} -->` }).html.includes('not valid'), 'old raw-token PRs refused');
assert.ok(page({ pr: '7', t: TOKEN }, { ...pr, state: 'closed', merged_at: null }).html.includes('already decided'), 'closed PR refused');
console.log('Review page: OK (sample saved to n8n/okc-21/sample-review.html)');

// Approve all
let r = submit({ action: 'approve_all' });
assert.equal(r.action, 'publish', r.html);
let d = after(r);
assert.equal(d.events.length, main.events.length + 1);
assert.equal(d.updated, '2026-12-07');
assert.ok(d.events.find((e) => e.id === '2021-11-atmospheric-river').costs.some((c) => c.id === 'public-9' && c.supersedes === arPublic.id));
assert.equal(after(r).events.find((e) => e.id === '2026-07-test-creek-wildfire').costs.length, 2, 'new event keeps its placeholder');
assert.ok(r.comment.includes('Published 6 of 6 changes as proposed'));
assert.equal(d.events.find((e) => e.id === '2026-07-test-creek-wildfire').completeness, 'partial', 'label follows checked figures');
console.log('Approve all: OK');

// Decline with edits and rejections
r = submit({
  action: 'apply',
  'd|cost|2021-11-atmospheric-river|public-9': 'reject',
  'd|media|2026-07-test-creek-wildfire|0': 'reject',
  'f|event|2026-07-test-creek-wildfire|title': 'Test Creek fire',
  'f|event|2026-07-test-creek-wildfire|places': 'West Kelowna, Kelowna',
  'f|cost|2026-07-test-creek-wildfire|insured-1|amount_cad': '$310,000,000',
  'f|cost|2026-07-test-creek-wildfire|insured-1|note': '',
});
assert.equal(r.action, 'publish', r.html);
d = after(r);
const tc = d.events.find((e) => e.id === '2026-07-test-creek-wildfire');
assert.equal(tc.title, 'Test Creek fire');
assert.deepEqual(tc.places, ['West Kelowna', 'Kelowna']);
assert.equal(tc.costs.find((c) => c.id === 'insured-1').amount_cad, 310000000);
assert.equal(tc.costs.find((c) => c.id === 'insured-1').note, null);
assert.equal(tc.media.length, 0, 'rejected story left out');
assert.ok(!d.events.find((e) => e.id === '2021-11-atmospheric-river').costs.some((c) => c.id === 'public-9'), 'rejected cost left out');
assert.ok(d.events.find((e) => e.id === '2021-11-atmospheric-river').media.some((m) => m.headline === 'Five years on'), 'kept story added');
assert.ok(r.comment.includes('**Rejected:**'));
console.log('Edit and reject: OK');

// Rejecting a new event drops everything under it
r = submit({ action: 'apply', 'd|event|2026-07-test-creek-wildfire': 'reject' });
d = after(r);
assert.ok(!d.events.some((e) => e.id === '2026-07-test-creek-wildfire'));
console.log('Reject new event: OK');

// A bad edit is caught by the site's validator and nothing is saved
r = submit({ action: 'apply', 'f|cost|2026-07-test-creek-wildfire|insured-1|source_url': 'not a link' });
assert.equal(r.action, 'error');
assert.ok(r.html.includes('source_url'), r.html);
console.log('Validator stops bad edits: OK');

// Reject everything
assert.equal(submit({ action: 'reject_all' }).action, 'reject');
const allRejected = submit({ action: 'apply', ...Object.fromEntries([...html.matchAll(/name="(d\|[^"]+)"/g)].map(([, n]) => [n, 'reject'])) });
assert.equal(allRejected.action, 'reject');
assert.equal(submit({ action: 'approve_all', t: 'x' }).action, 'error', 'wrong token refused on submit');
console.log('Reject all: OK\n\nAll review checks passed.');

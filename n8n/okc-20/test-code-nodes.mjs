// Local test for the OKC-20 Code nodes: runs them with n8n-like globals on sample
// inputs and checks the resulting events.json with the site's own validator.
// Usage: node n8n/okc-20/test-code-nodes.mjs   (needs network for the live feed check)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validate } from '../../src/lib/core.js';

const wf = JSON.parse(readFileSync(new URL('../okc-20-weekly-watcher.json', import.meta.url), 'utf8'));
const jsOf = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const repo = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const eventsText = repo('data/events.json');
const regions = JSON.parse(repo('data/regions.json'));
const cpi = JSON.parse(repo('data/cpi-bc.json'));

const outputs = {};
const now = { toFormat: (f) => (f === 'yyyy-MM-dd' ? '2026-12-07' : '2026-12-07-0700') };
function run(name, inputItems, pairedSource) {
  const items = inputItems.map((json) => ({ json }));
  const $input = { all: () => items, first: () => items[0] };
  const $ = (n) => ({
    all: () => outputs[n],
    first: () => outputs[n][0],
    itemMatching: (i) => outputs[pairedSource || n][i],
  });
  const fn = new Function('$input', '$', '$now', `return (async () => {\n${jsOf(name)}\n})();`);
  return fn($input, $, now).then((res) => { outputs[name] = res; return res; });
}

outputs['Get events.json'] = [{ json: { data: eventsText } }];
outputs['Get open pull requests'] = [{ json: { head: { ref: 'okc-20/2026-11-30-0700' }, body: 'x <!-- okc20-seen ["https://example.org/already-seen"] -->' } }];

// 1. Prepare headlines, from the live B.C. Gov News feed plus sample Google News items.
const feed = await fetch('https://news.gov.bc.ca/feed', { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OurKidsClimate/1.0)' } }).then((r) => r.text()).catch(() => '');
const live = [...feed.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => ({
  title: (it.match(/<title>([\s\S]*?)<\/title>/) || [])[1],
  link: (it.match(/<link>([\s\S]*?)<\/link>/) || [])[1],
  isoDate: new Date((it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]).toISOString(),
  contentSnippet: '',
}));
const fresh = new Date('2026-12-05T12:00:00Z').toISOString();
const Date0 = Date.now;
Date.now = () => new Date('2026-12-07T15:00:00Z').getTime();
const rss = [
  { title: 'Bald Range wildfire leads to $300M-plus in insured damage; uninsured turn to grants - Castanet', link: 'https://news.google.com/rss/articles/AAA', isoDate: fresh, contentSnippet: 'Bald Range wildfire leads to $300M-plus in insured damage Castanet' },
  { title: 'Bald Range wildfire leads to $300M-plus in insured damage; uninsured turn to grants - Yahoo', link: 'https://news.google.com/rss/articles/BBB', isoDate: fresh },
  { title: 'Already seen story - CBC', link: 'https://example.org/already-seen', isoDate: fresh },
  { title: 'Old story - CBC', link: 'https://news.google.com/rss/articles/OLD', isoDate: '2026-10-01T00:00:00Z' },
  { error: { message: 'feed failed' } },
  ...live.map((x) => ({ ...x, isoDate: fresh })),
];
const [prep] = await run('Prepare headlines', rss);
Date.now = Date0;
assert.equal(prep.json.headlines.filter((h) => h.title.startsWith('Bald Range')).length, 1, 'duplicate titles merged');
assert.ok(!prep.json.headlines.some((h) => h.link === 'https://example.org/already-seen'), 'links in open pull requests skipped');
assert.ok(!prep.json.headlines.some((h) => h.title.startsWith('Old story')), 'old stories dropped');
assert.equal(prep.json.headlines[0].outlet === 'Castanet' || prep.json.headlines.some((h) => h.outlet === 'Castanet'), true);
console.log(`Prepare headlines: ${prep.json.count} headlines (${live.length} live B.C. Gov News), ${prep.json.feedErrors} feed error`);

// 2. Pick leads, from a sample screening reply.
const bald = prep.json.headlines.find((h) => h.title.startsWith('Bald Range')).id;
const screen = { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ groups: [
  { action: 'media_only', event_id: '2021-11-atmospheric-river', label: 'Nov 2021 floods anniversary', headline_ids: [bald], why: 'x' },
  { action: 'new_event', event_id: null, label: 'Bald Range wildfire, 2026', headline_ids: [bald], why: 'Insured damage reported.' },
  { action: 'cost_update', event_id: 'no-such-event', label: 'bogus', headline_ids: [bald], why: 'x' },
  { action: 'cost_update', event_id: '2021-11-atmospheric-river', label: 'Nov 2021 floods DFAA', headline_ids: [bald], why: 'x' },
] }) }] };
const leads = await run('Pick leads', [screen]);
assert.deepEqual(leads.map((l) => l.json.action), ['cost_update', 'new_event', 'media_only'], 'unknown events dropped, cost updates first');
assert.ok(leads[1].json.researchInput.includes('central-okanagan = Central & North Okanagan'));
console.log(`Pick leads: ${leads.length} leads`);

// 3. Build changes, from sample research replies (one per lead).
const reply = (obj) => ({ stop_reason: 'end_turn', usage: { server_tool_use: { web_search_requests: 3 } }, content: [{ type: 'text', text: 'Here you go:\n' }, { type: 'text', text: JSON.stringify(obj) }] });
const research = [
  reply({ action: 'update_event', event_id: '2021-11-atmospheric-river', add_costs: [
    { type: 'public', program: 'Federal DFAA', amount_cad: 5000000000, dollar_year: 2021, status: 'preliminary', as_of: '2026-12-01', source_org: 'Public Safety Canada', source_url: 'https://www.publicsafety.gc.ca/example', supersedes: 'public-1', in_total: true, note: 'Federal share of the payment, reported in a release that also covers several other events in other provinces' },
    { type: 'insured', amount_cad: 999, dollar_year: 2021, status: 'final', as_of: null, source_org: 'IBC', source_url: null, supersedes: null },
  ], add_media: [{ outlet: 'CBC News', date: '2026-12', kind: 'looking_back', url: 'https://www.cbc.ca/news/x', headline: 'Five years on' }], add_sources: [{ label: 'B.C. Gov News', url: 'https://news.gov.bc.ca/releases/example' }], review_notes: ['Check the federal share.'], confidence: 'medium' }),
  reply({ action: 'new_event', event_id: null, new_event: { id: '2026-07-test-creek-wildfire', title: 'Test Creek wildfire', hazard: 'wildfire', start: '2026-07', end: '2026-08', when: 'July – August 2026', regions: ['central-okanagan', 'atlantis'], places: ['West Kelowna'], completeness: 'partial', summary: 'A wildfire destroyed homes near West Kelowna.', sources: [{ label: 'IBC release', url: 'https://www.ibc.ca/news-insights/news/bald-range' }], attribution: null },
    add_costs: [{ type: 'insured', program: 'IBC / CatIQ', amount_cad: 300000000, dollar_year: 2026, status: 'preliminary', as_of: '2026-11-30', source_org: 'Insurance Bureau of Canada', source_url: 'https://www.ibc.ca/news-insights/news/bald-range', supersedes: null, in_total: true, note: 'More than $300 million' }],
    add_media: [{ outlet: 'Castanet', date: '2026-11', kind: 'at_the_time', url: 'https://news.google.com/rss/articles/AAA', headline: 'google link is dropped' }, { outlet: 'Castanet', date: '2026-11', kind: 'at_the_time', url: 'https://www.castanet.net/news/x', headline: 'Bald Range wildfire leads to $300M-plus in insured damage' }], image_candidate: 'https://commons.wikimedia.org/wiki/File:Test_Creek_fire.jpg', review_notes: [], confidence: 'high' }),
  reply({ action: 'skip', skip_reason: 'Anniversary piece only.' }),
];
outputs['Pick leads'] = leads;
const [built] = await run('Build changes', research.map((r) => r), 'Pick leads');
const b = built.json;
assert.equal(b.hasChanges, true);
const after = JSON.parse(b.newText);
const errs = validate(after, regions, cpi);
assert.deepEqual(errs, [], `validator errors:\n${errs.join('\n')}`);
const ar = after.events.find((e) => e.id === '2021-11-atmospheric-river');
const arBefore = JSON.parse(eventsText).events.find((e) => e.id === '2021-11-atmospheric-river');
const added = ar.costs.filter((c) => !arBefore.costs.some((o) => o.id === c.id));
assert.equal(ar.costs.filter((c) => c.type === 'public').length, arBefore.costs.filter((c) => c.type === 'public').length + 1, 'revision added, original kept');
const rev = added.find((c) => c.type === 'public');
assert.equal(rev.supersedes, 'public-1');
assert.equal(rev.note, null, 'long card note removed');
assert.equal(ar.costs.filter((c) => c.type === 'insured').length, arBefore.costs.filter((c) => c.type === 'insured').length, 'sourceless figure dropped (placeholder not stacked)');
assert.equal(ar.sources.find((s) => s.label === 'B.C. Gov News').url, 'https://news.gov.bc.ca/releases/example', 'placeholder link filled');
const nb = after.events.find((e) => e.id === '2026-07-test-creek-wildfire');
assert.deepEqual(nb.regions, ['central-okanagan'], 'unknown region dropped');
assert.equal(nb.media.length, 1, 'Google News link dropped');
assert.ok(nb.costs.some((c) => c.type === 'public' && c.status === 'to_verify'), 'public placeholder added');
assert.equal(after.updated, '2026-12-07');
assert.ok(b.body.includes('was too long and was moved here'));
assert.equal(nb.image, null, 'picture is suggested, not added');
assert.ok(b.body.includes('**Suggested picture:** [Wikimedia Commons file](https://commons.wikimedia.org/wiki/File:Test_Creek_fire.jpg)'));
assert.ok(b.body.includes('npm run add-image -- 2026-07-test-creek-wildfire'));
assert.ok(!b.body.includes('Suggested picture:** [Wikimedia Commons file](undefined'));
assert.ok(b.body.includes('okc20-seen') && b.body.includes('Leads looked at but not added'));
assert.ok(b.newText.endsWith('}\n'));
assert.match(b.reviewToken, /^[a-f0-9]{32}$/);
assert.ok(!b.body.includes(b.reviewToken), 'review token not in the pull request');
assert.ok(b.body.includes(`<!-- okc20-token-sha256 ${createHash('sha256').update(b.reviewToken).digest('hex')} -->`), 'token hash in the pull request');
// Only the intended lines change.
const changed = b.newText.split('\n').length - eventsText.split('\n').length;
console.log(`Build changes: "${b.title}", +${changed} lines, branch ${b.branch}`);
console.log('--- email ---\n' + b.emailLines.join('\n'));
console.log('--- PR body (start) ---\n' + b.body.slice(0, 1400));
console.log('\nAll Code-node checks passed.');

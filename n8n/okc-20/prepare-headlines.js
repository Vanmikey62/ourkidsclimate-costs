// OKC-20 "Prepare headlines" (Code node, run once for all items).
// Input: one item per RSS entry from "Read feed". Output: one item with the
// de-duplicated headlines, the tracked events and the text for the screening call.
const REGIONS = __REGIONS__;
const FEED_COUNT = __FEED_COUNT__;
const MAX_AGE_DAYS = 8;
const cutoff = Date.now() - MAX_AGE_DAYS * 864e5;

const raw = $input.all().map((i) => i.json);
const feedErrors = raw.filter((r) => r.error).length;
if (feedErrors >= FEED_COUNT) throw new Error(`All ${FEED_COUNT} news feeds failed to load`);

// Links already handled in OKC-20 pull requests that are still open.
const seen = new Set();
for (const pr of $('Get open pull requests').all().map((i) => i.json)) {
  if (!pr || !pr.head || !String(pr.head.ref || '').startsWith('okc-20/')) continue;
  const m = String(pr.body || '').match(/<!-- okc20-seen (\[[\s\S]*?\]) -->/);
  if (m) { try { JSON.parse(m[1]).forEach((u) => seen.add(u)); } catch (e) { /* ignore */ } }
}

const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const hostOf = (u) => String(u || '').split('/')[2] || '';
const byTitle = new Map();
for (const r of raw) {
  if (!r.title || !r.link) continue;
  const t = Date.parse(r.isoDate || r.pubDate || '');
  if (t && t < cutoff) continue;
  if (seen.has(r.link)) continue;
  // Google News titles end in " - Outlet".
  let title = String(r.title).replace(/\s+/g, ' ').trim();
  let outlet = '';
  const m = title.match(/^(.*\S) - ([^-]{2,60})$/);
  if (m && hostOf(r.link) === 'news.google.com') { title = m[1]; outlet = m[2].trim(); }
  if (!outlet) outlet = hostOf(r.link) === 'news.gov.bc.ca' ? 'BC Gov News' : hostOf(r.link).replace(/^www\./, '');
  const key = norm(title);
  if (!key || byTitle.has(key)) continue;
  let snippet = String(r.contentSnippet || '').replace(/\s+/g, ' ').trim();
  if (norm(snippet).startsWith(key.slice(0, 40))) snippet = ''; // Google repeats the title
  byTitle.set(key, { title, outlet, date: t ? new Date(t).toISOString().slice(0, 10) : '', link: r.link, snippet: snippet.slice(0, 280) });
}
const headlines = [...byTitle.values()]
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, 150)
  .map((h, i) => ({ id: i + 1, ...h }));

const data = JSON.parse($('Get events.json').first().json.data);
const existing = data.events.map((e) => ({
  id: e.id, title: e.title, hazard: e.hazard, start: e.start, end: e.end, regions: e.regions, places: e.places || [],
  costs: e.costs.map((c) => ({ id: c.id, type: c.type, program: c.program, amount_cad: c.amount_cad, status: c.status, as_of: c.as_of, supersedes: c.supersedes })),
}));

const screenInput = 'Events already tracked:\n' + existing
  .map((e) => `- ${e.id} | ${e.title} | ${e.hazard} | ${e.start}${e.end ? ' to ' + e.end : ''} | ${e.regions.join(', ')} | places: ${e.places.join(', ')} | costs: ${e.costs.map((c) => `${c.id} ${c.type} ${c.amount_cad == null ? 'to verify' : '$' + c.amount_cad + ' ' + c.status}`).join('; ')}`)
  .join('\n')
  + '\n\nHeadlines from the past week:\n'
  + headlines.map((h) => `[${h.id}] ${h.date} | ${h.outlet} | ${h.title}${h.snippet ? ' | ' + h.snippet : ''}`).join('\n');

return [{ json: { count: headlines.length, feedErrors, seenCount: seen.size, headlines, existing, regions: REGIONS, screenInput } }];

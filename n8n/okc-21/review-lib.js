// OKC-21 shared code, put at the top of the "Review page" and "Apply decisions" Code nodes by
// n8n/build-okc-21.mjs. The site's own validator (src/lib/core.js) is inserted above this file.
const REGIONS = __REGIONS__;
const REVIEW_URL = '__REVIEW_URL__';
const DECIDE_URL = '__DECIDE_URL__';
const REPO_URL = 'https://github.com/__REPO__';

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dollars = (n) => (n == null ? 'To verify' : `$${Number(n).toLocaleString('en-CA')}`);
// The pull request holds only the SHA-256 of the review token (see n8n/sha256.js); the token is in the email link.
const tokenHashOf = (pr) => ((pr && pr.body) || '').match(/<!-- okc20-token-sha256 ([a-f0-9]{64}) -->/)?.[1] || null;
const parseFile = (text) => JSON.parse(typeof text === 'string' ? text : JSON.stringify(text));

/** Checks the link and the pull request; returns an error message or null. */
function checkAccess(pr, token) {
  if (!pr || pr.error || !pr.number) return 'This pull request could not be found.';
  if (!/^okc-20\//.test(pr.head && pr.head.ref)) return 'This page only reviews weekly watcher (OKC-20) pull requests.';
  if (!tokenHashOf(pr) || !/^[a-f0-9]{32}$/.test(String(token || '')) || tokenHashOf(pr) !== sha256Hex(String(token))) return 'This review link is not valid. Use the link in the latest OKC-20 email.';
  if (pr.state !== 'open') return pr.merged_at ? 'These changes were already published.' : 'This pull request is closed: these changes were already decided.';
  return null;
}

/** Each proposed change in the branch that main does not have yet. */
function diffItems(main, branch) {
  const items = [];
  const mainById = new Map(main.events.map((e) => [e.id, e]));
  for (const be of branch.events) {
    const me = mainById.get(be.id);
    const parent = me ? null : `event|${be.id}`;
    if (!me) items.push({ key: parent, kind: 'event', event: be, rec: be });
    const haveCost = new Set(me ? me.costs.map((c) => c.id) : []);
    be.costs.forEach((c) => {
      if (haveCost.has(c.id)) return;
      if (!me && c.amount_cad == null && !c.source_url) return; // placeholder of a new event
      items.push({ key: `cost|${be.id}|${c.id}`, kind: 'cost', event: be, parent, rec: c, old: me && c.supersedes ? me.costs.find((x) => x.id === c.supersedes) : null });
    });
    const haveMedia = new Set(me ? (me.media || []).map((m) => m.url) : []);
    (be.media || []).forEach((m, i) => { if (!haveMedia.has(m.url)) items.push({ key: `media|${be.id}|${i}`, kind: 'media', event: be, parent, rec: m }); });
    const haveSrc = new Set(me ? me.sources.filter((s) => s.url).map((s) => s.url) : []);
    be.sources.forEach((s, i) => { if (s.url && !haveSrc.has(s.url)) items.push({ key: `source|${be.id}|${i}`, kind: 'source', event: be, parent, rec: s }); });
  }
  return items;
}

const FIELDS = {
  event: [['title', 'Title'], ['when', 'When (shown on the card)'], ['summary', 'Summary', 'area'], ['places', 'Places (comma-separated)']],
  cost: [['amount_cad', 'Amount in dollars (blank = to verify)'], ['status', 'Status', 'status'], ['as_of', 'Published (YYYY-MM-DD)'], ['source_org', 'Source'], ['source_url', 'Source link'], ['note', 'Card note (max 70 characters)']],
  media: [['headline', 'Headline'], ['outlet', 'Outlet'], ['url', 'Link']],
  source: [['label', 'Label'], ['url', 'Link']],
};
const valueOf = (rec, name) => (name === 'places' ? (rec.places || []).join(', ') : rec[name] == null ? '' : rec[name]);

/** Applies the reviewer's edits for one item to a copy of its record. */
function edited(item, body) {
  const rec = JSON.parse(JSON.stringify(item.rec));
  const f = (name) => body[`f|${item.key}|${name}`];
  for (const [name] of FIELDS[item.kind]) {
    const raw = f(name);
    if (raw === undefined) continue;
    const v = String(raw).trim();
    if (name === 'places') rec.places = v.split(',').map((x) => x.trim()).filter(Boolean);
    else if (name === 'amount_cad') rec.amount_cad = v === '' ? null : Math.round(Number(v.replace(/[$,\s]/g, '')));
    else if (['note', 'as_of', 'source_org', 'source_url'].includes(name)) rec[name] = v === '' ? null : v;
    else if (v !== '') rec[name] = v;
  }
  if (item.kind === 'cost') {
    if (rec.amount_cad == null) rec.status = 'to_verify';
    else if (rec.status === 'to_verify') rec.status = 'preliminary';
  }
  return rec;
}

function nextCostId(costs, type) {
  const n = costs.filter((c) => c.type === type).map((c) => Number(String(c.id).split('-').pop()) || 0);
  return `${type}-${(n.length ? Math.max(...n) : 0) + 1}`;
}

/** Builds the new events.json from main plus the kept (and edited) changes. */
function applyDecisions(main, branch, body, today) {
  const data = JSON.parse(JSON.stringify(main));
  const items = diffItems(main, branch);
  const all = body.action === 'approve_all';
  const keep = (it) => all || body[`d|${it.key}`] !== 'reject';
  const kept = items.filter((it) => keep(it) && (!it.parent || keep(items.find((p) => p.key === it.parent))));
  const rejected = items.filter((it) => !kept.includes(it));
  const rec = (it) => (all ? JSON.parse(JSON.stringify(it.rec)) : edited(it, body));

  for (const be of branch.events) {
    const mine = kept.filter((it) => it.event.id === be.id);
    let e = data.events.find((x) => x.id === be.id);
    const eventItem = mine.find((it) => it.kind === 'event');
    if (!e && !eventItem) continue;
    if (!e) {
      e = { ...rec(eventItem), costs: be.costs.filter((c) => c.amount_cad == null && !c.source_url), media: [], sources: be.sources.filter((s) => !s.url) };
      data.events.push(e);
    }
    for (const it of mine.filter((x) => x.kind === 'cost')) {
      const c = rec(it);
      if (e.costs.some((x) => x.id === c.id)) c.id = nextCostId(e.costs, c.type);
      if (c.supersedes && !e.costs.some((x) => x.id === c.supersedes)) c.supersedes = null;
      e.costs.push(c);
    }
    for (const t of ['insured', 'public']) {
      if (!e.costs.some((c) => c.type === t)) e.costs.push({ id: nextCostId(e.costs, t), type: t, program: null, amount_cad: null, dollar_year: Number(e.start.slice(0, 4)), status: 'to_verify', as_of: null, source_org: null, source_url: null, supersedes: null, in_total: true, note: 'No figure found yet' });
    }
    // The card label follows the checked figures: both kinds = complete, one kind = partial.
    const replaced = new Set(e.costs.map((c) => c.supersedes).filter(Boolean));
    const has = (t) => e.costs.some((c) => c.type === t && c.amount_cad != null && !replaced.has(c.id));
    if (has('insured') && has('public')) e.completeness = 'complete';
    else if (has('insured') || has('public')) e.completeness = 'partial';
    // A placeholder that a kept figure replaces stays in the file (history), as on the site.
    e.costs.sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id, undefined, { numeric: true }));
    e.media = e.media || [];
    for (const it of mine.filter((x) => x.kind === 'media')) e.media.push(rec(it));
    e.media.sort((a, b) => a.date.localeCompare(b.date));
    for (const it of mine.filter((x) => x.kind === 'source')) {
      const s = rec(it);
      const ph = e.sources.find((x) => x.url == null && x.label.toLowerCase() === s.label.toLowerCase());
      if (ph) ph.url = s.url; else e.sources.push(s);
    }
  }
  data.updated = today;
  return { data, kept, rejected };
}

const label = (it) => it.kind === 'event' ? `New event: ${it.rec.title}`
  : it.kind === 'cost' ? `${it.rec.type === 'insured' ? 'Insured' : 'Government / uninsured'} cost, ${it.event.title}: ${dollars(it.rec.amount_cad)}`
  : it.kind === 'media' ? `Story, ${it.event.title}: ${it.rec.headline}`
  : `Source, ${it.event.title}: ${it.rec.label}`;

const STYLE = `
  body { margin: 0; font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #17211C; background: #F4F7F5; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 16px 64px; }
  h1 { font-size: 24px; margin: 0 0 6px; } h2 { font-size: 18px; margin: 28px 0 10px; }
  .muted { color: #5B6B63; font-size: 14px; }
  .item { background: #fff; border: 1px solid #DDE5E0; border-radius: 12px; padding: 14px 16px; margin: 10px 0; }
  .item.child { margin-left: 18px; }
  .item h3 { font-size: 15px; margin: 0 0 8px; }
  .choice { display: flex; gap: 16px; margin: 0 0 10px; font-weight: 600; }
  .choice label { display: flex; gap: 6px; align-items: center; cursor: pointer; }
  .item:has(input[value=reject]:checked) { background: #FBEFEF; border-color: #E8B4B4; }
  .item:has(input[value=reject]:checked) .fields { display: none; }
  .fields label { display: block; font-size: 12px; font-weight: 600; color: #3A4A42; margin-top: 8px; }
  input[type=text], textarea, select { width: 100%; box-sizing: border-box; font: inherit; font-size: 14px; padding: 7px 9px; border: 1px solid #C9D4CE; border-radius: 8px; background: #fff; }
  textarea { min-height: 80px; }
  .note { font-size: 13px; color: #5B6B63; margin: 4px 0 0; }
  .bar { position: sticky; bottom: 0; background: #F4F7F5; padding: 14px 0; display: flex; gap: 10px; flex-wrap: wrap; border-top: 1px solid #DDE5E0; margin-top: 24px; }
  button { font: inherit; font-weight: 700; border: 0; border-radius: 10px; padding: 11px 18px; cursor: pointer; }
  .go { background: #1E6B45; color: #fff; } .no { background: #fff; color: #A12C2C; border: 1px solid #E0B4B4; }
  .hero { background: #E6F2EB; border: 1px solid #B9DCC8; border-radius: 12px; padding: 16px; margin: 16px 0; }
  .bad { background: #FBEFEF; border: 1px solid #E8B4B4; border-radius: 12px; padding: 16px; margin: 16px 0; }
  a { color: #1E5FA8; }
`;
const page = (title, inner) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${STYLE}</style></head><body><main>${inner}</main></body></html>`;
const messagePage = (title, text, ok) => page(title, `<h1>${esc(title)}</h1><div class="${ok ? 'hero' : 'bad'}">${text}</div><p class="muted"><a href="${REPO_URL}/pulls?q=is%3Apr">Pull requests on GitHub</a></p>`);

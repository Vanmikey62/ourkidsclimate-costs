// OKC-20 "Build changes" (Code node, run once for all items).
// Input: one research reply per lead. Applies the proposals to data/events.json
// (never overwriting a figure: revisions are new records with `supersedes`) and
// writes the pull request text. The GitHub check on the pull request runs the
// full data validation; this step only cleans up what it can and notes it.
const HAZARDS = __HAZARDS__;
const REGION_KEYS = __REGIONS__.map((r) => r.key);
const COMPLETENESS = ['complete', 'partial', 'event_only', 'to_verify'];
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isUrl = (u) => typeof u === 'string' && /^https:\/\/\S+$/.test(u) && !/^https:\/\/news\.google\.com\//.test(u);
const str = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);
const money = (n) => (n >= 1e9 ? `$${+(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${+(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString('en-CA')}`);
const esc = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

const sourceText = $('Get events.json').first().json.data;
const data = JSON.parse(sourceText);
const now = $now;
const today = now.toFormat('yyyy-MM-dd');

function nextId(costs, type) {
  const n = costs.filter((c) => c.type === type).map((c) => Number(String(c.id).split('-').pop()) || 0);
  return `${type}-${(n.length ? Math.max(...n) : 0) + 1}`;
}

function addCosts(event, list, notes) {
  const added = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (c.type !== 'insured' && c.type !== 'public') { notes.push('Dropped a cost record with an unknown type.'); continue; }
    const amount = Number.isFinite(c.amount_cad) && c.amount_cad > 0 ? Math.round(c.amount_cad) : null;
    const rec = {
      id: nextId(event.costs, c.type),
      type: c.type,
      program: str(c.program),
      amount_cad: amount,
      dollar_year: Number.isInteger(c.dollar_year) ? c.dollar_year : Number(event.start.slice(0, 4)),
      status: c.status,
      as_of: YMD.test(c.as_of || '') ? c.as_of : null,
      source_org: str(c.source_org),
      source_url: isUrl(c.source_url) ? c.source_url : null,
      supersedes: event.costs.some((x) => x.id === c.supersedes && x.type === c.type) ? c.supersedes : null,
      in_total: c.in_total !== false,
      note: str(c.note),
    };
    if (HAZARDS.includes(c.hazard) && c.hazard !== event.hazard) rec.hazard = c.hazard;
    if (rec.note && rec.note.length > 80) { notes.push(`Card note for the ${c.type} cost was too long and was moved here: ${rec.note}`); rec.note = null; }
    if (c.supersedes && !rec.supersedes) notes.push(`Ignored "supersedes: ${c.supersedes}" on a ${c.type} record (no such ${c.type} record).`);
    if (rec.amount_cad != null && (!rec.source_url || !rec.as_of || !rec.source_org)) {
      notes.push(`Removed the ${c.type} amount ${money(rec.amount_cad)} because its source link, publication date or publisher was missing.`);
      rec.amount_cad = null;
    }
    if (rec.amount_cad == null) rec.status = 'to_verify';
    else if (!['preliminary', 'revised', 'final'].includes(rec.status)) rec.status = 'preliminary';
    // Two placeholders never stack: a placeholder only replaces nothing.
    if (rec.amount_cad == null && !rec.supersedes && event.costs.some((x) => x.type === c.type && x.amount_cad == null)) continue;
    event.costs.push(rec);
    added.push(rec);
  }
  return added;
}

function addMedia(event, list) {
  event.media = event.media || [];
  const have = new Set(event.media.map((m) => m.url));
  const added = [];
  for (const m of Array.isArray(list) ? list : []) {
    if (!isUrl(m.url) || have.has(m.url) || !str(m.outlet) || !str(m.headline) || !YM.test(m.date || '')) continue;
    const item = { outlet: m.outlet.trim(), date: m.date, kind: m.kind === 'looking_back' ? 'looking_back' : 'at_the_time', url: m.url, headline: m.headline.trim() };
    event.media.push(item);
    have.add(m.url);
    added.push(item);
  }
  event.media.sort((a, b) => a.date.localeCompare(b.date));
  return added;
}

function addSources(event, list) {
  const have = new Set(event.sources.map((s) => s.url || s.label));
  const added = [];
  for (const s of Array.isArray(list) ? list : []) {
    const label = str(s.label);
    const url = isUrl(s.url) ? s.url : null;
    if (!label || !url || have.has(url)) continue;
    // A real link replaces a "to add" placeholder with the same label.
    const ph = event.sources.find((x) => x.url == null && x.label.toLowerCase() === label.toLowerCase());
    if (ph) ph.url = url; else event.sources.push({ label, url });
    have.add(url);
    added.push({ label, url });
  }
  return added;
}

const done = [];
const skipped = [];
const problems = [];
const seenLinks = [];

$input.all().forEach((item, i) => {
  const lead = $('Pick leads').itemMatching(i).json;
  (lead.headlines || []).forEach((h) => seenLinks.push(h.link));
  const r = item.json;
  const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  if (r.stop_reason === 'refusal') { problems.push(`${lead.label}: the research call was declined.`); return; }
  if (r.stop_reason === 'pause_turn') { problems.push(`${lead.label}: research stopped before finishing (too many searches).`); return; }
  let p;
  try { p = JSON.parse((text.match(/\{[\s\S]*\}/) || [text])[0]); } catch (e) {
    problems.push(`${lead.label}: the reply was not valid JSON: ${text.slice(0, 300)}`);
    return;
  }
  const notes = Array.isArray(p.review_notes) ? p.review_notes.filter((n) => typeof n === 'string') : [];
  const commons = /^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^\s]+$/;
  const imageCandidate = typeof p.image_candidate === 'string' && commons.test(p.image_candidate) ? p.image_candidate : null;
  const searches = (r.usage && r.usage.server_tool_use && r.usage.server_tool_use.web_search_requests) || 0;

  if (p.action === 'skip') { skipped.push({ label: lead.label, reason: str(p.skip_reason) || 'No reason given' }); return; }

  if (p.action === 'new_event') {
    const n = p.new_event || {};
    const start = YM.test(n.start || '') ? n.start : null;
    const regions = (Array.isArray(n.regions) ? n.regions : []).filter((k) => REGION_KEYS.includes(k));
    const why = !start ? 'no valid start month' : Number(start.slice(0, 4)) < 2000 ? 'before 2000'
      : !HAZARDS.includes(n.hazard) ? `unknown hazard "${n.hazard}"` : !regions.length ? 'no valid region' : !str(n.title) || !str(n.summary) ? 'missing title or summary' : '';
    if (why) { skipped.push({ label: lead.label, reason: `Proposal could not be used (${why}).` }); return; }
    const slug = String(n.id || n.title).toLowerCase().replace(/^\d{4}(-\d{2})?-/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'event';
    let id = `${start}-${slug}`;
    if (data.events.some((e) => e.id === id)) { skipped.push({ label: lead.label, reason: `An event with id ${id} already exists.` }); return; }
    const event = {
      id,
      title: n.title.trim(),
      hazard: n.hazard,
      start,
      end: YM.test(n.end || '') && n.end >= start ? n.end : null,
      when: str(n.when) || start,
      regions,
      places: (Array.isArray(n.places) ? n.places : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()),
      completeness: COMPLETENESS.includes(n.completeness) ? n.completeness : 'to_verify',
      summary: n.summary.trim(),
      costs: [],
      sources: [],
      attribution: n.attribution && isUrl(n.attribution.url) && str(n.attribution.label) ? { label: n.attribution.label.trim(), url: n.attribution.url } : null,
      image: null,
      media_note: null,
      media: [],
    };
    addSources(event, n.sources);
    addSources(event, p.add_sources);
    const costs = addCosts(event, p.add_costs, notes);
    for (const t of ['insured', 'public']) {
      if (!event.costs.some((c) => c.type === t)) {
        event.costs.push({ id: `${t}-${event.costs.filter((c) => c.type === t).length + 1}`, type: t, program: null, amount_cad: null, dollar_year: Number(start.slice(0, 4)), status: 'to_verify', as_of: null, source_org: null, source_url: null, supersedes: null, in_total: true, note: 'No figure found yet' });
      }
    }
    event.costs.sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id, undefined, { numeric: true }));
    const media = addMedia(event, p.add_media);
    if (!event.sources.length) notes.push('No primary source link was found; add one before merging.');
    data.events.push(event);
    done.push({ kind: 'New event', event, costs, media, notes, imageCandidate, confidence: p.confidence, lead, searches });
    return;
  }

  if (p.action === 'update_event') {
    const event = data.events.find((e) => e.id === (p.event_id || lead.event_id));
    if (!event) { skipped.push({ label: lead.label, reason: `Unknown event id ${p.event_id}.` }); return; }
    const costs = addCosts(event, p.add_costs, notes);
    const media = addMedia(event, p.add_media);
    const sources = addSources(event, p.add_sources);
    const picture = !event.image ? imageCandidate : null;
    if (!costs.length && !media.length && !sources.length && !picture) { skipped.push({ label: lead.label, reason: 'Nothing new to add.' }); return; }
    done.push({ kind: costs.length ? 'Cost update' : 'Coverage update', event, costs, media, sources, notes, imageCandidate: picture, confidence: p.confidence, lead, searches });
    return;
  }
  problems.push(`${lead.label}: unknown action "${p.action}".`);
});

if (!done.length) {
  if (problems.length) throw new Error(`No changes made. Problems:\n- ${problems.join('\n- ')}`);
  return [{ json: { hasChanges: false, skipped, problems } }];
}

data.updated = today;
const newText = `${JSON.stringify(data, null, 2)}\n`;

// Pull request text
// The review token makes the Approve / Decline links in the email work only for this pull request.
// It goes only in the email; the pull request gets its SHA-256, so a public PR can't be used to publish.
const randomBytes16 = () => (globalThis.crypto && globalThis.crypto.getRandomValues ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16))) : Array.from({ length: 16 }, () => Math.floor(Math.random() * 256)));
const reviewToken = randomBytes16().map((x) => x.toString(16).padStart(2, '0')).join('');
const costRow = (c) => `| ${c.type === 'insured' ? 'Insured' : 'Government / uninsured'} | ${c.amount_cad == null ? 'To verify' : money(c.amount_cad) + ` (${c.dollar_year} dollars)`} | ${c.status}${c.supersedes ? `, replaces ${c.supersedes}` : ''}${c.in_total ? '' : ', not counted in totals'} | ${c.source_url ? `[${esc(c.source_org || 'source')}](${c.source_url})` : '—'} | ${esc(c.note || '')} |`;
const sections = done.map((d, n) => {
  const e = d.event;
  const lines = [
    `## ${n + 1}. ${d.kind}: ${e.title} (${e.when})`,
    `\`${e.id}\` · ${e.hazard.replace('_', ' ')} · confidence: **${d.confidence || 'not stated'}**`,
    '',
  ];
  if (d.kind === 'New event') lines.push(`> ${e.summary}`, '', `Regions: ${e.regions.join(', ')} · Places: ${e.places.join(', ') || '—'}`, '');
  if (d.costs.length) lines.push('| Cost | Amount (as reported) | Status | Source | Note |', '|---|---|---|---|---|', ...d.costs.map(costRow), '');
  if (d.media.length) lines.push(`**Media added (${d.media.length}):**`, ...d.media.map((m) => `- [${esc(m.headline)}](${m.url}) — ${esc(m.outlet)}, ${m.date} (${m.kind.replace(/_/g, ' ')})`), '');
  if (d.sources && d.sources.length) lines.push('**Sources added:** ' + d.sources.map((s) => `[${esc(s.label)}](${s.url})`).join(', '), '');
  if (d.imageCandidate) lines.push(`**Suggested picture:** [Wikimedia Commons file](${d.imageCandidate}) — check it shows this event, then ask Claude to add it (or run \`npm run add-image -- ${e.id} ${d.imageCandidate}\`). Until then the card shows a ${e.hazard.replace('_', ' ')} illustration.`, '');
  else if (!e.image) lines.push(`**Picture:** none found yet; the card shows a ${e.hazard.replace('_', ' ')} illustration.`, '');
  if (d.notes.length) lines.push('**Check before merging:**', ...d.notes.map((x) => `- ${x}`), '');
  lines.push('<details><summary>Headlines that triggered this</summary>', '', ...d.lead.headlines.map((h) => `- ${h.date} · ${esc(h.outlet)} · ${esc(h.title)}`), '', '</details>', '');
  return lines.join('\n');
});
const body = [
  `Proposed by the weekly watcher (n8n workflow OKC-20) on ${today}. Nothing here is live until you merge.`,
  '',
  '**How to review:** use the Approve or Decline button in the OKC-20 email. Decline opens a page where you can edit or reject each change; only what you keep is published. Please do not merge this pull request on GitHub: the review page publishes the changes and closes it. New events show a hazard illustration until a free-to-use picture is added.',
  '',
  ...sections,
  skipped.length ? ['## Leads looked at but not added', ...skipped.map((s) => `- ${esc(s.label)}: ${esc(s.reason)}`), ''].join('\n') : '',
  problems.length ? ['## Problems', ...problems.map((p) => `- ${esc(p)}`), ''].join('\n') : '',
  `<!-- okc20-seen ${JSON.stringify([...new Set(seenLinks)])} -->`,
  `<!-- okc20-token-sha256 ${sha256Hex(reviewToken)} -->`,
].join('\n');

const counts = { new: done.filter((d) => d.kind === 'New event').length, upd: done.filter((d) => d.kind !== 'New event').length };
const title = `Weekly watcher ${today}: ${[counts.new && `${counts.new} new event${counts.new > 1 ? 's' : ''}`, counts.upd && `${counts.upd} update${counts.upd > 1 ? 's' : ''}`].filter(Boolean).join(', ')}`;

return [{
  json: {
    hasChanges: true,
    newText,
    branch: `okc-20/${now.toFormat('yyyy-MM-dd-HHmm')}`,
    title,
    body,
    reviewToken,
    commitMessage: `${title} [OKC-20]`,
    emailLines: done.map((d) => `${d.kind}: ${d.event.title} (${d.event.when})${d.costs.filter((c) => c.amount_cad != null).map((c) => ` · ${c.type} ${money(c.amount_cad)}`).join('')}`),
    skipped,
    problems,
    searches: done.reduce((s, d) => s + d.searches, 0),
  },
}];

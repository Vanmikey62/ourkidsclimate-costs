// OKC-20 "Pick leads" (Code node, run once for all items).
// Reads the screening reply and returns one item per lead to research (at most 5),
// cost updates first. No items means a quiet week: the run ends here.
const MAX_LEADS = 5;
const reply = $input.first().json;
if (reply.stop_reason === 'refusal') throw new Error('The screening call was declined (refusal)');
const text = (reply.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
let parsed;
try { parsed = JSON.parse(text); } catch (e) {
  throw new Error(`Screening reply was not JSON (stop: ${reply.stop_reason}): ${text.slice(0, 400)}`);
}

const prep = $('Prepare headlines').first().json;
const byId = new Map(prep.headlines.map((h) => [h.id, h]));
const tracked = new Map(JSON.parse($('Get events.json').first().json.data).events.map((e) => [e.id, e]));
const order = { cost_update: 0, new_event: 1, media_only: 2 };
const today = $now.toFormat('yyyy-MM-dd');

const leads = (parsed.groups || [])
  .map((g) => ({ ...g, headlines: (g.headline_ids || []).map((i) => byId.get(i)).filter(Boolean) }))
  .filter((g) => g.headlines.length && order[g.action] !== undefined)
  .filter((g) => g.action === 'new_event' || tracked.has(g.event_id))
  .sort((a, b) => order[a.action] - order[b.action])
  .slice(0, MAX_LEADS);

return leads.map((g) => {
  const ev = g.action === 'new_event' ? null : tracked.get(g.event_id);
  const ask = g.action === 'new_event'
    ? 'Lead type: possible new event. Research it and, if it qualifies, propose it as action "new_event".'
    : g.action === 'cost_update'
      ? `Lead type: new or revised cost figure for the tracked event ${g.event_id}. Propose it as action "update_event".`
      : `Lead type: news coverage of the tracked event ${g.event_id}. Propose action "update_event" with add_media (and any cost figure you find), or "skip".`;
  const researchInput = [
    `Today is ${today}.`,
    ask,
    `Lead: ${g.label}. Screening note: ${g.why}`,
    '',
    'Headlines (Google News links cannot be opened; search for these stories):',
    ...g.headlines.map((h) => `- ${h.date} | ${h.outlet} | ${h.title}${h.snippet ? ' | ' + h.snippet : ''}${h.link.includes('news.google.com') ? '' : ' | ' + h.link}`),
    '',
    ev ? 'The tracked event as it stands now:\n' + JSON.stringify({ ...ev, image: undefined }, null, 1) : 'Tracked events (to avoid duplicates): ' + [...tracked.values()].map((e) => `${e.id} (${e.title})`).join('; '),
    '',
    'Region keys you may use: ' + prep.regions.map((r) => `${r.key} = ${r.name} (${r.districts.join(', ')})`).join('; '),
  ].join('\n');
  return { json: { ...g, researchInput } };
});

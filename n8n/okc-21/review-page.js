// OKC-21 "Review page" (Code node, run once). Builds the page that the email's Approve and
// Decline buttons open: every proposed change, each editable, with Keep / Reject.
const q = $('Open review page').first().json.query || {};
const pr = $('Get pull request').first().json;
const denied = checkAccess(pr, q.t);
if (denied) return [{ json: { html: messagePage('Review link', esc(denied), false) } }];

let main, branch;
try {
  main = parseFile($('Get main events').first().json.data);
  branch = parseFile($('Get proposed events').first().json.data);
} catch (e) {
  return [{ json: { html: messagePage('Could not load the changes', esc(`GitHub did not return the data files (${e.message}). Try the link again in a minute.`), false) } }];
}
const items = diffItems(main, branch);
const approve = q.mode === 'approve';

const field = (it, [name, text, type]) => {
  const n = esc(`f|${it.key}|${name}`);
  const v = valueOf(it.rec, name);
  if (type === 'area') return `<label>${esc(text)}<textarea name="${n}">${esc(v)}</textarea></label>`;
  if (type === 'status') {
    return `<label>${esc(text)}<select name="${n}">${['preliminary', 'revised', 'final', 'to_verify'].map((s) => `<option value="${s}"${s === v ? ' selected' : ''}>${s.replace('_', ' ')}</option>`).join('')}</select></label>`;
  }
  return `<label>${esc(text)}<input type="text" name="${n}" value="${esc(v)}"></label>`;
};

const extra = (it) => {
  const r = it.rec;
  if (it.kind === 'event') return `<p class="note">${esc(it.rec.hazard.replace('_', ' '))} · regions: ${esc(r.regions.map((k) => (REGIONS.find((x) => x.key === k) || { name: k }).name).join(', '))}</p>`;
  if (it.kind === 'cost') {
    return `<p class="note">${esc(r.program || '')}${r.dollar_year ? ` · ${r.dollar_year} dollars` : ''}${r.in_total === false ? ' · not counted in totals' : ''}`
      + `${it.old ? ` · replaces ${esc(it.old.id)} (${esc(dollars(it.old.amount_cad))})` : ''}`
      + `${r.source_url ? ` · <a href="${esc(r.source_url)}" target="_blank" rel="noopener">open source</a>` : ''}</p>`;
  }
  if (it.kind === 'media') return `<p class="note">${esc(r.date)} · ${esc(r.kind.replace(/_/g, ' '))} · <a href="${esc(r.url)}" target="_blank" rel="noopener">open story</a></p>`;
  return `<p class="note"><a href="${esc(r.url)}" target="_blank" rel="noopener">open source</a></p>`;
};

const card = (it) => `
  <div class="item${it.parent ? ' child' : ''}">
    <h3>${esc(label(it))}</h3>
    <div class="choice">
      <label><input type="radio" name="${esc(`d|${it.key}`)}" value="keep" checked> Keep</label>
      <label><input type="radio" name="${esc(`d|${it.key}`)}" value="reject"> Reject</label>
    </div>
    ${extra(it)}
    <div class="fields">${FIELDS[it.kind].map((f) => field(it, f)).join('')}</div>
  </div>`;

const groups = [...new Set(items.map((it) => it.event.id))].map((id) => {
  const its = items.filter((it) => it.event.id === id);
  const e = its[0].event;
  return `<h2>${esc(e.title)} <span class="muted">(${esc(e.when)})</span></h2>${its.map(card).join('')}`;
});

const hidden = `<input type="hidden" name="pr" value="${pr.number}"><input type="hidden" name="t" value="${esc(q.t)}">`;
const html = page(`Review: ${pr.title}`, `
  <h1>${esc(pr.title)}</h1>
  <p class="muted">${items.length} proposed change${items.length === 1 ? '' : 's'} from the weekly watcher. Nothing is published until you choose below.
  Full details and the watcher's notes: <a href="${esc(pr.html_url)}" target="_blank" rel="noopener">pull request #${pr.number}</a>.</p>
  <form method="post" action="${DECIDE_URL}">
    ${hidden}
    ${approve ? `<div class="hero"><b>Approve:</b> publish all ${items.length} changes exactly as proposed.<br><br><button class="go" name="action" value="approve_all">Publish all ${items.length} changes</button></div>
      <p class="muted">Or change or reject single items below, then press "Publish my choices".</p>` : `<p class="muted">Set any item to <b>Reject</b>, fix wording or figures in place, then press "Publish my choices". Rejecting a new event also rejects its figures, stories and sources.</p>`}
    ${groups.join('')}
    <div class="bar">
      <button class="go" name="action" value="apply">Publish my choices</button>
      <button class="no" name="action" value="reject_all" formnovalidate>Reject everything</button>
    </div>
  </form>`);
return [{ json: { html } }];

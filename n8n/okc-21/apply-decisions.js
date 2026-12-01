// OKC-21 "Apply decisions" (Code node, run once). Reads the submitted review form, builds the
// new events.json from main plus the kept changes, and checks it with the site's validator.
// Output action: "publish" (save to main), "reject" (close only) or "error" (show html).
const body = $('Submit decisions').first().json.body || {};
const pr = $('Get pull request (form)').first().json;
const denied = checkAccess(pr, body.t);
if (denied) return [{ json: { action: 'error', html: messagePage('Not published', esc(denied), false) } }];

const today = $now.setZone('America/Vancouver').toFormat('yyyy-MM-dd');
const who = 'the reviewer (OKC-21 review page)';

if (body.action === 'reject_all') {
  return [{ json: { action: 'reject', pr: pr.number, branch: pr.head.ref,
    comment: `Rejected in full by ${who} on ${today}. Nothing was published.`,
    html: messagePage('Rejected', `Nothing was published. Pull request #${pr.number} is closed.`, true) } }];
}

let main, branch, cpi, mainSha;
try {
  const m = $('Get main events (form)').first().json;
  mainSha = m.sha;
  main = JSON.parse(Buffer.from(m.content, 'base64').toString('utf8'));
  branch = parseFile($('Get proposed events (form)').first().json.data);
  cpi = parseFile($('Get CPI').first().json.data);
} catch (e) {
  return [{ json: { action: 'error', html: messagePage('Not published', esc(`GitHub did not return the data files (${e.message}). Go back and try again in a minute.`), false) } }];
}

const { data, kept, rejected } = applyDecisions(main, branch, body, today);
if (!kept.length) {
  return [{ json: { action: 'reject', pr: pr.number, branch: pr.head.ref,
    comment: `All ${rejected.length} changes were rejected by ${who} on ${today}. Nothing was published.`,
    html: messagePage('Rejected', `You rejected all ${rejected.length} changes, so nothing was published. Pull request #${pr.number} is closed.`, true) } }];
}

const errors = validate(data, { regions: REGIONS }, cpi);
if (errors.length) {
  return [{ json: { action: 'error', html: messagePage('Not published: please fix these', `<p>The data check found ${errors.length} problem${errors.length === 1 ? '' : 's'}. Use your browser's Back button (your edits are kept), fix them and submit again.</p><ul>${errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`, false) } }];
}

const editedNote = body.action === 'approve_all' ? 'as proposed' : 'after review';
const list = (its) => its.map((it) => `- ${label(it)}`).join('\n');
const newText = `${JSON.stringify(data, null, 2)}\n`;
return [{ json: {
  action: 'publish',
  pr: pr.number,
  branch: pr.head.ref,
  mainSha,
  content: Buffer.from(newText, 'utf8').toString('base64'),
  commitMessage: `${pr.title} (${kept.length} of ${kept.length + rejected.length} changes, ${editedNote}) [OKC-21]\n\nFrom pull request #${pr.number}.`,
  comment: `Published ${kept.length} of ${kept.length + rejected.length} changes ${editedNote} by ${who} on ${today}.\n\n**Published:**\n${list(kept)}${rejected.length ? `\n\n**Rejected:**\n${list(rejected)}` : ''}`,
  html: messagePage('Published', `<p>${kept.length} change${kept.length === 1 ? '' : 's'} saved to the site's data${rejected.length ? `; ${rejected.length} rejected` : ''}.</p><p>The live site rebuilds automatically and shows the changes in a few minutes.</p>`, true),
} }];

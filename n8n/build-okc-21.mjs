// Builds n8n/okc-21-review.json: the review pages behind the Approve / Decline buttons in
// the OKC-20 email. Usage: node n8n/build-okc-21.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), 'utf8');
const regions = JSON.parse(read('../data/regions.json')).regions;

const REPO = 'Vanmikey62/ourkidsclimate-costs';
const GH = `https://api.github.com/repos/${REPO}`;
export const N8N = 'https://n8n.srv1170092.hstgr.cloud';
export const REVIEW_PATH = 'okc21-review';
const DECIDE_PATH = 'okc21-decide';

// The site's validator, without its ES module exports, so the Code node can run it.
const core = read('../src/lib/core.js').replace(/^export /gm, '');
const lib = `${read('sha256.js')}\n${read('okc-21/review-lib.js')}`
  .replace('__REGIONS__', JSON.stringify(regions.map(({ key, name }) => ({ key, name }))))
  .replace('__REVIEW_URL__', `${N8N}/webhook/${REVIEW_PATH}`)
  .replace('__DECIDE_URL__', `${N8N}/webhook/${DECIDE_PATH}`)
  .replace('__REPO__', REPO);
export const codeOf = (f) => `${f === 'apply-decisions.js' ? `${core}\n` : ''}${lib}\n${read(`okc-21/${f}`)}`;

const expr = (s) => {
  if ((s.match(/\{\{/g) || []).length !== (s.match(/\}\}/g) || []).length) throw new Error(`"}}" inside expression: ${s.slice(0, 80)}`);
  return s;
};
const ghCred = { githubApi: { id: 'OHaKCShJ9gquRWti', name: 'GitHub OKC' } };
const accept = (v) => ({ parameters: [{ name: 'Accept', value: v }, { name: 'X-GitHub-Api-Version', value: '2022-11-28' }] });
// Errors flow on as normal items ({ error }) so every path still answers the browser.
const gh = (id, name, pos, method, url, { raw = false, body = null } = {}) => ({
  id, name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: pos,
  retryOnFail: true, maxTries: 2, waitBetweenTries: 2000, onError: 'continueRegularOutput', alwaysOutputData: true,
  parameters: {
    method, url: expr(url), authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
    sendHeaders: true, headerParameters: accept(raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json'),
    ...(body ? { sendBody: true, specifyBody: 'json', jsonBody: expr(body) } : {}),
    options: { timeout: 30000, ...(raw ? { response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } : {}) },
  },
  credentials: ghCred,
});
const respond = (id, name, pos, body) => ({
  id, name, type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.5, position: pos,
  parameters: { respondWith: 'text', responseBody: expr(body),
    options: { responseHeaders: { entries: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }, { name: 'Cache-Control', value: 'no-store' }] } } },
});
const isTrue = (id, name, pos, left) => ({
  id, name, type: 'n8n-nodes-base.if', typeVersion: 2.3, position: pos,
  parameters: { options: {}, conditions: { combinator: 'and', options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
    conditions: [{ id: `${id}c`, leftValue: expr(left), rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] } },
});
const PR = "$('Apply decisions').first().json";

const nodes = [
  // Review page (GET)
  { id: 'w1', name: 'Open review page', type: 'n8n-nodes-base.webhook', typeVersion: 2.1, position: [0, 0], webhookId: 'okc21-review',
    parameters: { httpMethod: 'GET', path: REVIEW_PATH, responseMode: 'responseNode', options: {} } },
  gh('h1', 'Get pull request', [220, 0], 'GET', `=${GH}/pulls/{{ parseInt($json.query.pr) || 0 }}`),
  gh('h2', 'Get main events', [440, 0], 'GET', `${GH}/contents/data/events.json?ref=main`, { raw: true }),
  gh('h3', 'Get proposed events', [660, 0], 'GET', `=${GH}/contents/data/events.json?ref={{ encodeURIComponent(($('Get pull request').first().json.head || {}).ref || 'main') }}`, { raw: true }),
  { id: 'c1', name: 'Review page', type: 'n8n-nodes-base.code', typeVersion: 2, position: [880, 0], parameters: { jsCode: codeOf('review-page.js') } },
  respond('r1', 'Show review page', [1100, 0], '={{ $json.html }}'),

  // Decisions (POST from the page)
  { id: 'w2', name: 'Submit decisions', type: 'n8n-nodes-base.webhook', typeVersion: 2.1, position: [0, 400], webhookId: 'okc21-decide',
    parameters: { httpMethod: 'POST', path: DECIDE_PATH, responseMode: 'responseNode', options: {} } },
  gh('h4', 'Get pull request (form)', [220, 400], 'GET', `=${GH}/pulls/{{ parseInt($json.body.pr) || 0 }}`),
  gh('h5', 'Get main events (form)', [440, 400], 'GET', `${GH}/contents/data/events.json?ref=main`),
  gh('h6', 'Get proposed events (form)', [660, 400], 'GET', `=${GH}/contents/data/events.json?ref={{ encodeURIComponent(($('Get pull request (form)').first().json.head || {}).ref || 'main') }}`, { raw: true }),
  gh('h7', 'Get CPI', [880, 400], 'GET', `${GH}/contents/data/cpi-bc.json?ref=main`, { raw: true }),
  { id: 'c2', name: 'Apply decisions', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1100, 400], parameters: { jsCode: codeOf('apply-decisions.js') } },
  isTrue('i1', 'Publish?', [1320, 400], "={{ $json.action === 'publish' }}"),
  isTrue('i2', 'Reject?', [1540, 560], "={{ $json.action === 'reject' }}"),
  gh('h8', 'Save to main', [1540, 300], 'PUT', `${GH}/contents/data/events.json`,
    { body: "={{ JSON.stringify({ message: $json.commitMessage, content: $json.content, sha: $json.mainSha, branch: 'main' }) }}" }),
  isTrue('i3', 'Saved?', [1760, 300], '={{ !!($json.commit && $json.commit.sha) }}'),
  gh('h9', 'Comment on pull request', [1980, 400], 'POST', `=${GH}/issues/{{ ${PR}.pr }}/comments`,
    { body: `={{ JSON.stringify({ body: ${PR}.comment }) }}` }),
  gh('h10', 'Close pull request', [2200, 400], 'PATCH', `=${GH}/pulls/{{ ${PR}.pr }}`, { body: "={{ JSON.stringify({ state: 'closed' }) }}" }),
  gh('h11', 'Delete branch', [2420, 400], 'DELETE', `=${GH}/git/refs/heads/{{ ${PR}.branch }}`),
  respond('r2', 'Show result', [2640, 400], `={{ ${PR}.html }}`),
  { id: 'c3', name: 'Save failed page', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1980, 200],
    parameters: { jsCode: read('okc-21/result-helpers.js') } },
  respond('r3', 'Show save error', [2200, 200], '={{ $json.html }}'),
];

const ok = (to) => [{ node: to, type: 'main', index: 0 }];
const connections = {
  'Open review page': { main: [ok('Get pull request')] },
  'Get pull request': { main: [ok('Get main events')] },
  'Get main events': { main: [ok('Get proposed events')] },
  'Get proposed events': { main: [ok('Review page')] },
  'Review page': { main: [ok('Show review page')] },
  'Submit decisions': { main: [ok('Get pull request (form)')] },
  'Get pull request (form)': { main: [ok('Get main events (form)')] },
  'Get main events (form)': { main: [ok('Get proposed events (form)')] },
  'Get proposed events (form)': { main: [ok('Get CPI')] },
  'Get CPI': { main: [ok('Apply decisions')] },
  'Apply decisions': { main: [ok('Publish?')] },
  'Publish?': { main: [ok('Save to main'), ok('Reject?')] },
  'Reject?': { main: [ok('Comment on pull request'), ok('Show result')] },
  'Save to main': { main: [ok('Saved?')] },
  'Saved?': { main: [ok('Comment on pull request'), ok('Save failed page')] },
  'Comment on pull request': { main: [ok('Close pull request')] },
  'Close pull request': { main: [ok('Delete branch')] },
  'Delete branch': { main: [ok('Show result')] },
  'Save failed page': { main: [ok('Show save error')] },
};

const workflow = { name: 'OKC-21 Disaster cost review pages', nodes, connections,
  settings: { executionOrder: 'v1', timezone: 'America/Vancouver', saveManualExecutions: true } };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(join(here, 'okc-21-review.json'), `${JSON.stringify(workflow, null, 2)}\n`);
  console.log(`Wrote n8n/okc-21-review.json (${nodes.length} nodes)`);
}

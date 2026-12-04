// Builds n8n/okc-22-evacuations.json: the weekly refresh of data/evacuation-areas.csv from
// B.C.'s Historical Orders and Alerts. The CSV code is src/lib/evac-areas.js, the same file the
// site and scripts/update-evacuations.mjs use, inserted into the Code node.
// Usage: node n8n/build-okc-22.mjs   (set OKC_REVIEWER_EMAIL to write a file ready to import)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { evacPageUrl } from '../src/lib/evac-areas.js';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = 'Vanmikey62/ourkidsclimate-costs';
const GH = `https://api.github.com/repos/${REPO}`;
const FILE = 'data/evacuation-areas.csv';
// The reviewer's address is kept out of the repo (see build-okc-20.mjs).
const REVIEWER = process.env.OKC_REVIEWER_EMAIL || 'REVIEWER_EMAIL_SET_IN_N8N';
const PAGES = 3; // 5,000 records a page; the Code node stops the run if the last page is full

const lib = readFileSync(join(here, '..', 'src', 'lib', 'evac-areas.js'), 'utf8').replace(/^export /gm, '');
export const CODE = {
  pages: `return Array.from({ length: ${PAGES} }, (_, i) => ({ json: { start: i * 5000 } }));`,
  csv: `${lib}\n${readFileSync(join(here, 'okc-22', 'build-csv.js'), 'utf8')}`,
};

const github = { githubApi: { id: 'OHaKCShJ9gquRWti', name: 'GitHub OKC' } };
const retry = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, onError: 'continueErrorOutput' };
const ghHeaders = (accept) => ({ parameters: [{ name: 'Accept', value: accept }, { name: 'X-GitHub-Api-Version', value: '2022-11-28' }] });

const nodes = [
  { id: 't1', name: 'Mondays 6:30am PT', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.3, position: [0, 100],
    parameters: { rule: { interval: [{ field: 'cronExpression', expression: '30 6 * * 1' }] } } },
  { id: 'c0', name: 'Page addresses', type: 'n8n-nodes-base.code', typeVersion: 2, position: [220, 100], onError: 'continueErrorOutput',
    parameters: { jsCode: CODE.pages } },
  { id: 'h1', name: 'Get orders and alerts', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [440, 100], ...retry,
    parameters: { method: 'GET', url: `=${evacPageUrl('{{ $json.start }}')}`, options: { timeout: 120000 } } },
  { id: 'c1', name: 'Build CSV', type: 'n8n-nodes-base.code', typeVersion: 2, position: [660, 100], onError: 'continueErrorOutput',
    parameters: { jsCode: CODE.csv } },
  { id: 'h2', name: 'Get current CSV', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [880, 100], ...retry,
    parameters: { method: 'GET', url: `${GH}/contents/${FILE}?ref=main`, authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
      sendHeaders: true, headerParameters: ghHeaders('application/vnd.github.raw+json'),
      options: { timeout: 60000, response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } },
    credentials: github },
  { id: 'i1', name: 'Changed?', type: 'n8n-nodes-base.if', typeVersion: 2.3, position: [1100, 100],
    parameters: { conditions: { options: { caseSensitive: true, typeValidation: 'loose', version: 3 }, combinator: 'and',
      conditions: [{ id: 'ch1', leftValue: "={{ $('Build CSV').first().json.csv !== ($json.data || '') }}", rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] },
    options: {} } },
  { id: 'h3', name: 'Get file sha', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [1320, 40], ...retry,
    // The object media type returns the sha even for files over 1 MB (without their content).
    parameters: { method: 'GET', url: `${GH}/contents/${FILE}?ref=main`, authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
      sendHeaders: true, headerParameters: ghHeaders('application/vnd.github.object+json'), options: { timeout: 60000 } },
    credentials: github },
  { id: 'h4', name: 'Commit CSV', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [1540, 40], ...retry,
    parameters: { method: 'PUT', url: `${GH}/contents/${FILE}`, authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
      sendHeaders: true, headerParameters: ghHeaders('application/vnd.github+json'), sendBody: true, specifyBody: 'json',
      jsonBody: "={{ JSON.stringify({ message: 'Evacuation records: ' + $('Build CSV').first().json.areas + ' areas (OKC-22 weekly refresh)', branch: 'main', content: $('Build CSV').first().json.b64, sha: $json.sha }) }}",
      options: { timeout: 120000 } },
    credentials: github },
  { id: 'e1', name: 'Collect errors', type: 'n8n-nodes-base.aggregate', typeVersion: 1, position: [1320, 400],
    parameters: { aggregate: 'aggregateAllItemData', destinationFieldName: 'errors', options: {} } },
  { id: 'm1', name: 'Email alert', type: 'n8n-nodes-base.gmail', typeVersion: 2.2, position: [1540, 400],
    parameters: { resource: 'message', operation: 'send', sendTo: REVIEWER, emailType: 'text',
      subject: '=OKC-22 evacuation refresh: {{ $json.errors.length }} error(s)',
      message: "=The weekly evacuation records refresh hit an error on {{ $now.toFormat('yyyy-MM-dd HH:mm') }}. The site keeps last week's figures; next Monday's run will try again.\n\nFirst error:\n{{ JSON.stringify($json.errors[0].error || $json.errors[0], null, 2).slice(0, 3000) }}\n\nOpen n8n and check the latest OKC-22 execution.",
      options: { appendAttribution: false } },
    credentials: { gmailOAuth2: { id: 'YTsKEtKOOI2Phr9z', name: 'Gmail Vanmikey' } } },
];

const ok = (to) => [{ node: to, type: 'main', index: 0 }];
const err = ok('Collect errors');
const connections = {
  'Mondays 6:30am PT': { main: [ok('Page addresses')] },
  'Page addresses': { main: [ok('Get orders and alerts'), err] },
  'Get orders and alerts': { main: [ok('Build CSV'), err] },
  'Build CSV': { main: [ok('Get current CSV'), err] },
  'Get current CSV': { main: [ok('Changed?'), err] },
  'Changed?': { main: [ok('Get file sha'), []] },
  'Get file sha': { main: [ok('Commit CSV'), err] },
  'Commit CSV': { main: [[], err] },
  'Collect errors': { main: [ok('Email alert')] },
};

const workflow = {
  name: 'OKC-22 Weekly evacuation records refresh',
  nodes, connections,
  settings: { executionOrder: 'v1', timezone: 'America/Vancouver', saveManualExecutions: true },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] || join(here, 'okc-22-evacuations.json');
  writeFileSync(out, `${JSON.stringify(workflow, null, 2)}\n`);
  console.log(`Wrote ${out} (${nodes.length} nodes)`);
}
export default workflow;

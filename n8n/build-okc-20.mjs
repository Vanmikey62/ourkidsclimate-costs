// Builds n8n/okc-20-weekly-watcher.json from the prompt and Code-node files in n8n/okc-20/.
// Usage: node n8n/build-okc-20.mjs
// The workflow lives in n8n (id in n8n/README.md); this file is its source of truth.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { HAZARDS } from '../src/lib/core.js';
import { N8N, REVIEW_PATH } from './build-okc-21.mjs';

const REVIEW_URL = `${N8N}/webhook/${REVIEW_PATH}`;

const here = dirname(fileURLToPath(import.meta.url));
const src = (f) => readFileSync(join(here, 'okc-20', f), 'utf8');
const regions = JSON.parse(readFileSync(join(here, '..', 'data', 'regions.json'), 'utf8')).regions;

const REPO = 'Vanmikey62/ourkidsclimate-costs';
const GH = `https://api.github.com/repos/${REPO}`;
// The reviewer's address is kept out of the repo: the live n8n nodes hold it. Set OKC_REVIEWER_EMAIL
// when rebuilding the workflow file to import it; otherwise the file has a placeholder to fill in n8n.
const REVIEWER = process.env.OKC_REVIEWER_EMAIL || 'REVIEWER_EMAIL_SET_IN_N8N';

const gn = (q) => `https://news.google.com/rss/search?hl=en-CA&gl=CA&ceid=CA:en&q=${encodeURIComponent(q).replace(/%20/g, '+')}`;
const FEEDS = [
  { name: 'Google News: B.C. disaster costs', url: gn('("B.C." OR "British Columbia") ("insured damage" OR "insured losses" OR "disaster financial assistance" OR DFAA OR "recovery funding" OR "disaster recovery") when:7d') },
  { name: 'Google News: IBC', url: gn('site:ibc.ca when:7d') },
  { name: 'Google News: B.C. disasters with damage', url: gn('("B.C." OR "British Columbia") ("atmospheric river" OR wildfire OR flooding OR "extreme heat" OR windstorm OR landslide OR drought OR hailstorm) ("homes destroyed" OR damage OR "state of emergency" OR "evacuation order") when:7d') },
  { name: 'Google News: B.C. Gov News disasters', url: gn('site:news.gov.bc.ca (flood OR wildfire OR storm OR "disaster financial assistance" OR recovery OR drought OR heat) when:7d') },
  { name: 'B.C. Gov News (all releases)', url: 'https://news.gov.bc.ca/feed' },
];

const SCREEN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['groups'],
  properties: {
    groups: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['action', 'event_id', 'label', 'headline_ids', 'why'],
        properties: {
          action: { type: 'string', enum: ['new_event', 'cost_update', 'media_only'] },
          event_id: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          label: { type: 'string' },
          headline_ids: { type: 'array', items: { type: 'integer' } },
          why: { type: 'string' },
        },
      },
    },
  },
};

// build-changes.js writes only the SHA-256 of the review token into the PR, so it gets sha256.js.
const code = (f) => (f === 'build-changes.js' ? `${readFileSync(join(here, 'sha256.js'), 'utf8')}\n` : '') + src(f)
  .replace('__REGIONS__', JSON.stringify(regions.map(({ key, name, districts }) => ({ key, name, districts }))))
  .replace('__HAZARDS__', JSON.stringify(Object.keys(HAZARDS)))
  .replace('__FEED_COUNT__', String(FEEDS.length));

// n8n ends an expression at the first "}}", so nothing below may contain one.
const expr = (s) => {
  if (s.includes('}}', 0) && s.indexOf('}}') !== s.length - 2) throw new Error(`"}}" inside expression: ${s.slice(0, 80)}`);
  return s;
};

const ghHeaders = { parameters: [{ name: 'Accept', value: 'application/vnd.github+json' }, { name: 'X-GitHub-Api-Version', value: '2022-11-28' }] };
const ghCred = { githubApi: { id: 'OHaKCShJ9gquRWti', name: 'GitHub OKC' } };
const anthropicCred = { anthropicApi: { id: 'VoxayL5FWGKQSBPP', name: 'Anthropic – OKC' } };
const gmailCred = { gmailOAuth2: { id: 'YTsKEtKOOI2Phr9z', name: 'Gmail Vanmikey' } };
const retry = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };

const gh = (id, name, pos, method, url, body) => ({
  id, name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: pos, ...retry, onError: 'continueErrorOutput',
  parameters: {
    method, url, authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
    sendHeaders: true, headerParameters: ghHeaders,
    ...(body ? { sendBody: true, specifyBody: 'json', jsonBody: expr(body) } : {}),
    options: { timeout: 60000 },
  },
  credentials: ghCred,
});

const nodes = [
  { id: 't1', name: 'Mondays 7am PT', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.3, position: [0, 0],
    parameters: { rule: { interval: [{ field: 'cronExpression', expression: '0 7 * * 1' }] } } },
  { id: 't2', name: 'Manual run', type: 'n8n-nodes-base.webhook', typeVersion: 2.1, position: [0, 200], webhookId: 'okc-run-20-7c4d',
    parameters: { httpMethod: 'POST', path: 'okc-run-20-7c4d', responseMode: 'onReceived', options: {} } },
  { id: 'p0', name: 'Prompts', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [220, 100], executeOnce: true,
    notes: 'Edit the prompts here. Source files: n8n/okc-20/*.md in the ourkidsclimate-costs repo.',
    parameters: { mode: 'manual', includeOtherFields: false, options: {}, assignments: { assignments: [
      { id: 'a1', name: 'screen_system', type: 'string', value: src('screen-prompt.md') },
      { id: 'a2', name: 'research_system', type: 'string', value: src('research-prompt.md') },
      { id: 'a3', name: 'screen_schema', type: 'string', value: JSON.stringify(SCREEN_SCHEMA) },
    ] } } },
  { id: 'g0', name: 'Get events.json', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [440, 100], ...retry, onError: 'continueErrorOutput',
    parameters: { method: 'GET', url: `${GH}/contents/data/events.json?ref=main`, authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'Accept', value: 'application/vnd.github.raw+json' }, { name: 'X-GitHub-Api-Version', value: '2022-11-28' }] },
      options: { timeout: 60000, response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } },
    credentials: ghCred },
  { id: 'g1', name: 'Get open pull requests', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [660, 100], ...retry, onError: 'continueErrorOutput', alwaysOutputData: true,
    parameters: { method: 'GET', url: `${GH}/pulls?state=open&per_page=50`, authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
      sendHeaders: true, headerParameters: ghHeaders, options: { timeout: 60000 } },
    credentials: ghCred },
  { id: 'f0', name: 'Feed list', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [880, 100], executeOnce: true,
    parameters: { mode: 'raw', jsonOutput: JSON.stringify({ feeds: FEEDS }, null, 2), includeOtherFields: false, options: {} } },
  { id: 'f1', name: 'One feed per item', type: 'n8n-nodes-base.splitOut', typeVersion: 1, position: [1100, 100],
    parameters: { fieldToSplitOut: 'feeds', options: {} } },
  { id: 'f2', name: 'Read feed', type: 'n8n-nodes-base.rssFeedRead', typeVersion: 1.2, position: [1320, 100], onError: 'continueRegularOutput', retryOnFail: true, maxTries: 2, waitBetweenTries: 5000,
    parameters: { url: '={{ $json.url }}', options: {} } },
  { id: 'c1', name: 'Prepare headlines', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1540, 100], onError: 'continueErrorOutput',
    parameters: { jsCode: code('prepare-headlines.js') } },
  { id: 'i1', name: 'Any headlines?', type: 'n8n-nodes-base.if', typeVersion: 2.3, position: [1760, 0],
    parameters: { options: {}, conditions: { combinator: 'and', options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{ id: 'h1', leftValue: '={{ $json.count }}', rightValue: 0, operator: { type: 'number', operation: 'gt' } }] } } },
  { id: 'a1', name: 'Screen headlines', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [1980, -80], ...retry, onError: 'continueErrorOutput',
    parameters: { method: 'POST', url: 'https://api.anthropic.com/v1/messages', authentication: 'predefinedCredentialType', nodeCredentialType: 'anthropicApi',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }] },
      sendBody: true, specifyBody: 'json',
      jsonBody: expr("={{ JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 8000, output_config: { effort: 'low', format: { type: 'json_schema', schema: JSON.parse($('Prompts').first().json.screen_schema) } }, system: $('Prompts').first().json.screen_system, messages: [ { role: 'user', content: $json.screenInput } ] }) }}"),
      options: { timeout: 180000 } },
    credentials: anthropicCred },
  { id: 'c2', name: 'Pick leads', type: 'n8n-nodes-base.code', typeVersion: 2, position: [2200, -80], onError: 'continueErrorOutput',
    parameters: { jsCode: code('pick-groups.js') } },
  { id: 'a2', name: 'Research lead', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [2420, -160], retryOnFail: true, maxTries: 2, waitBetweenTries: 10000, onError: 'continueErrorOutput',
    notes: 'Claude Opus 5.5 with web search and web fetch, one lead at a time. Server-side fallback is on (fallbacks: default).',
    parameters: { method: 'POST', url: 'https://api.anthropic.com/v1/messages', authentication: 'predefinedCredentialType', nodeCredentialType: 'anthropicApi',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }, { name: 'anthropic-beta', value: 'server-side-fallback-2026-07-01' }] },
      sendBody: true, specifyBody: 'json',
      jsonBody: expr("={{ JSON.stringify({ model: 'claude-opus-5-5', max_tokens: 16000, output_config: { effort: 'medium' }, fallbacks: 'default', system: $('Prompts').first().json.research_system, tools: [ { type: 'web_search_20260209', name: 'web_search', max_uses: 15, user_location: { type: 'approximate', region: 'British Columbia', country: 'CA', timezone: 'America/Vancouver' } }, { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 10 } ], messages: [ { role: 'user', content: $json.researchInput } ] }) }}"),
      options: { timeout: 600000, batching: { batch: { batchSize: 1, batchInterval: 2000 } } } },
    credentials: anthropicCred },
  { id: 'c3', name: 'Build changes', type: 'n8n-nodes-base.code', typeVersion: 2, position: [2640, -160], onError: 'continueErrorOutput',
    parameters: { jsCode: code('build-changes.js') } },
  { id: 'i2', name: 'Any changes?', type: 'n8n-nodes-base.if', typeVersion: 2.3, position: [2860, -240],
    parameters: { options: {}, conditions: { combinator: 'and', options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{ id: 'h2', leftValue: '={{ $json.hasChanges }}', rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] } } },
  gh('g2', 'Get main branch', [3080, -320], 'GET', `${GH}/git/ref/heads/main`),
  gh('g3', 'Get head commit', [3300, -320], 'GET', `=${GH}/git/commits/{{ $json.object.sha }}`),
  gh('g4', 'Create tree', [3520, -320], 'POST', `${GH}/git/trees`,
    "={{ JSON.stringify({ base_tree: $json.tree.sha, tree: [ { path: 'data/events.json', mode: '100644', type: 'blob', content: $('Build changes').first().json.newText } ] }) }}"),
  gh('g5', 'Create commit', [3740, -320], 'POST', `${GH}/git/commits`,
    "={{ JSON.stringify({ message: $('Build changes').first().json.commitMessage, tree: $json.sha, parents: [ $('Get main branch').first().json.object.sha ] }) }}"),
  gh('g6', 'Create branch', [3960, -320], 'POST', `${GH}/git/refs`,
    "={{ JSON.stringify({ ref: 'refs/heads/' + $('Build changes').first().json.branch, sha: $json.sha }) }}"),
  gh('g7', 'Open pull request', [4180, -320], 'POST', `${GH}/pulls`,
    "={{ JSON.stringify({ title: $('Build changes').first().json.title, head: $('Build changes').first().json.branch, base: 'main', body: $('Build changes').first().json.body }) }}"),
  { id: 'm1', name: 'Email reviewer', type: 'n8n-nodes-base.gmail', typeVersion: 2.2, position: [4400, -320], webhookId: 'okc20-review', onError: 'continueErrorOutput',
    parameters: { resource: 'message', operation: 'send', sendTo: REVIEWER, emailType: 'html',
      subject: "=OKC-20: {{ $('Build changes').first().json.title }}",
      message: expr(`={{ (() => { const b = $('Build changes').first().json; const e = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); const link = '${REVIEW_URL}?pr=' + $json.number + '&t=' + b.reviewToken; const btn = (href, text, bg) => '<a href="' + href + '" style="display:inline-block;padding:12px 22px;margin:0 8px 8px 0;border-radius:8px;background:' + bg + ';color:#fff;font-weight:bold;text-decoration:none">' + text + '</a>'; return '<p>The weekly watcher proposed these changes to the B.C. disaster cost tracker:</p><ul>' + b.emailLines.map(l => '<li>' + e(l) + '</li>').join('') + '</ul>' + (b.skipped.length ? '<p style="color:#5B6B63">Looked at but not added: ' + e(b.skipped.map(s => s.label).join('; ')) + '</p>' : '') + '<p>' + btn(link + '&mode=approve', 'Approve', '#1E6B45') + btn(link, 'Decline / edit', '#A12C2C') + '</p><p style="color:#5B6B63">Approve opens a page with one button to publish everything as proposed. Decline / edit lists each change so you can fix it or reject it. Nothing is published until you press a button on that page. Sources and notes: <a href="' + $json.html_url + '">pull request #' + $json.number + '</a>.</p>'; })() }}`),
      options: { appendAttribution: false } },
    credentials: gmailCred },
  { id: 'e1', name: 'Collect errors', type: 'n8n-nodes-base.aggregate', typeVersion: 1, position: [3080, 400],
    parameters: { aggregate: 'aggregateAllItemData', destinationFieldName: 'errors', options: {} } },
  { id: 'e2', name: 'Email alert', type: 'n8n-nodes-base.gmail', typeVersion: 2.2, position: [3300, 400], webhookId: 'okc20-alert',
    parameters: { resource: 'message', operation: 'send', sendTo: REVIEWER, emailType: 'text',
      subject: '=OKC-20 weekly watcher: {{ $json.errors.length }} error(s)',
      message: ("=The weekly disaster cost watcher hit errors on {{ $now.toFormat('yyyy-MM-dd HH:mm') }}. No pull request was opened for the failed part of this run; next Monday's run will try again.\n\nFirst error:\n{{ JSON.stringify($json.errors[0].error || $json.errors[0], null, 2).slice(0, 3000) }}\n\nOpen n8n and check the latest OKC-20 execution."),
      options: { appendAttribution: false } },
    credentials: gmailCred },
];

const ok = (to) => [{ node: to, type: 'main', index: 0 }];
const withErr = (to) => ({ main: [ok(to), ok('Collect errors')] });
const connections = {
  'Mondays 7am PT': { main: [ok('Prompts')] },
  'Manual run': { main: [ok('Prompts')] },
  Prompts: { main: [ok('Get events.json')] },
  'Get events.json': withErr('Get open pull requests'),
  'Get open pull requests': withErr('Feed list'),
  'Feed list': { main: [ok('One feed per item')] },
  'One feed per item': { main: [ok('Read feed')] },
  'Read feed': { main: [ok('Prepare headlines')] },
  'Prepare headlines': withErr('Any headlines?'),
  'Any headlines?': { main: [ok('Screen headlines'), []] },
  'Screen headlines': withErr('Pick leads'),
  'Pick leads': withErr('Research lead'),
  'Research lead': withErr('Build changes'),
  'Build changes': withErr('Any changes?'),
  'Any changes?': { main: [ok('Get main branch'), []] },
  'Get main branch': withErr('Get head commit'),
  'Get head commit': withErr('Create tree'),
  'Create tree': withErr('Create commit'),
  'Create commit': withErr('Create branch'),
  'Create branch': withErr('Open pull request'),
  'Open pull request': withErr('Email reviewer'),
  'Email reviewer': { main: [[], ok('Collect errors')] },
  'Collect errors': { main: [ok('Email alert')] },
};

const workflow = {
  name: 'OKC-20 Weekly disaster cost watcher',
  nodes,
  connections,
  settings: { executionOrder: 'v1', timezone: 'America/Vancouver', saveManualExecutions: true },
};
writeFileSync(join(here, 'okc-20-weekly-watcher.json'), `${JSON.stringify(workflow, null, 2)}\n`);
console.log(`Wrote n8n/okc-20-weekly-watcher.json (${nodes.length} nodes)`);

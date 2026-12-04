# n8n workflows

## OKC-20 Weekly disaster cost watcher

n8n workflow id `jwXC0hTnYAy5k3Mg` on n8n.srv1170092.hstgr.cloud. Runs Mondays at 7:00 a.m. B.C. time. Manual run: `POST https://n8n.srv1170092.hstgr.cloud/webhook/okc-run-20-7c4d` (only while the workflow is active).

What it does:

1. Reads B.C. Gov News and four Google News searches covering the past 7 days (see `FEEDS` in `build-okc-20.mjs`). Skips links already handled in an open OKC-20 pull request.
2. **Screen** (Claude Haiku 5.5, structured output): groups the headlines by disaster and keeps up to 5 leads, labelled `cost_update`, `new_event` or `media_only`.
3. **Research** (Claude Opus 5.5 with web search and web fetch, one lead at a time): finds the primary source and proposes changes as JSON. A dollar figure must come from a page it fetched.
4. **Build changes** (Code): applies the proposals to `data/events.json` without overwriting anything (revisions are new cost records with `supersedes`), drops figures without a source, link or date, and writes the pull request text.
5. Commits to a new branch `okc-20/<date-time>`, opens a pull request (holding the proposal and a fingerprint (SHA-256) of a secret review token), and emails the reviewer (address set in the n8n Gmail nodes, not stored here) with **Approve** and **Decline / edit** buttons. Nothing is published until a button on the review page (OKC-21, below) is pressed. Don't merge these pull requests on GitHub.

A quiet week opens no pull request and sends no email. Any error goes to the same address as "OKC-20 weekly watcher: N error(s)".

Credentials: GitHub OKC, Anthropic – OKC, Gmail Vanmikey.

### Changing it

The files here are the source of truth:

- `okc-20/screen-prompt.md`, `okc-20/research-prompt.md`: the two Claude prompts (also editable in n8n in the "Prompts" node; copy changes back here)
- `okc-20/prepare-headlines.js`, `okc-20/pick-groups.js`, `okc-20/build-changes.js`: the Code nodes
- `build-okc-20.mjs`: feeds, models, schedule, node wiring

After editing, run:

```
node n8n/build-okc-20.mjs              # writes okc-20-weekly-watcher.json
node n8n/okc-20/test-code-nodes.mjs    # runs the Code nodes on sample data and validates the result
```

then update the changed nodes in n8n (or import `okc-20-weekly-watcher.json` as a new workflow).

## OKC-21 Disaster cost review pages

n8n workflow id `BIbP54xhcLjEWaPz`, always active. It serves the pages behind the buttons in the OKC-20 email:

- `GET /webhook/okc21-review?pr=<n>&t=<token>[&mode=approve]` lists every proposed change (new event, cost figure, story, source) with Keep / Reject and editable fields. With `mode=approve` (the Approve button) it also shows one "Publish all" button. Opening the page changes nothing, so email link scanners can't publish anything.
- `POST /webhook/okc21-decide` (the page's form) checks the token, rebuilds `data/events.json` from **main** plus the kept and edited changes, runs the site's own validator (`src/lib/core.js`, copied into the Code node) and, if it passes, commits straight to main, comments on the pull request with what was published and rejected, closes it and deletes its branch. "Reject everything" (or rejecting every item) only closes it. If the data check fails, the page lists the problems and nothing is saved.

The email link carries a random review token. The pull request holds only its SHA-256, in a hidden `<!-- okc20-token-sha256 ... -->` comment, so a link only works for its own open pull request, and reading a public pull request gives nobody a working link. The SHA-256 code (`n8n/sha256.js`) is plain JavaScript added to the top of the Code nodes. For a pull request opened by hand, put `<!-- okc20-token-sha256 $(node -e "console.log(require('crypto').createHash('sha256').update('TOKEN').digest('hex'))") -->` in its body and use TOKEN in the link.

Source files: `okc-21/review-lib.js` (shared), `okc-21/review-page.js`, `okc-21/apply-decisions.js`, `okc-21/result-helpers.js`, `build-okc-21.mjs` (wiring). After editing run:

```
node n8n/build-okc-21.mjs            # writes okc-21-review.json
node n8n/okc-21/test-review.mjs      # sample proposal: page, approve, edit, reject, validation
```

The "Apply decisions" node in n8n holds a slightly trimmed copy (validator without the display helpers); importing `okc-21-review.json` gives the full version.

Publishing commits to main, and Cloudflare Workers Builds (connected 2026-12-01) rebuilds and deploys the site from main automatically within a few minutes.
## OKC-22 Weekly evacuation records refresh

n8n workflow `BM0bUcRl7dIVjWJR`, Mondays 6:30am Pacific (before OKC-20). Source: `build-okc-22.mjs` → `okc-22-evacuations.json`; the "Build CSV" Code node is `src/lib/evac-areas.js` (exports stripped) plus `okc-22/build-csv.js`.

1. Fetches B.C.'s Historical Orders and Alerts from the DataBC WFS in pages of 5,000 (three pages; the run stops with an error if the last page is full).
2. Drops exact duplicates and writes the CSV (`data/evacuation-areas.csv`), refusing a result under 5,000 records so a broken service never wipes the file.
3. Compares it with the file on `main` and commits only if something changed. The site groups and links the areas when it builds (`src/lib/evacuations.js`).
4. Any error emails the reviewer (address set in the n8n Gmail node, not stored here); the site keeps last week's figures.

Test locally against the live service: `node n8n/okc-22/test-code-nodes.mjs` (it also checks the n8n output matches the committed CSV). Refresh by hand: `node scripts/update-evacuations.mjs`.

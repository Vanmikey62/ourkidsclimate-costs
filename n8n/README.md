# n8n workflows

## OKC-20 Weekly disaster cost watcher

n8n workflow id `jwXC0hTnYAy5k3Mg` on n8n.srv1170092.hstgr.cloud. Runs Mondays at 7:00 a.m. B.C. time. Manual run: `POST https://n8n.srv1170092.hstgr.cloud/webhook/okc-run-20-7c4d` (only while the workflow is active).

What it does:

1. Reads B.C. Gov News and four Google News searches covering the past 7 days (see `FEEDS` in `build-okc-20.mjs`). Skips links already handled in an open OKC-20 pull request.
2. **Screen** (Claude Haiku 5.5, structured output): groups the headlines by disaster and keeps up to 5 leads, labelled `cost_update`, `new_event` or `media_only`.
3. **Research** (Claude Opus 5.5 with web search and web fetch, one lead at a time): finds the primary source and proposes changes as JSON. A dollar figure must come from a page it fetched.
4. **Build changes** (Code): applies the proposals to `data/events.json` without overwriting anything (revisions are new cost records with `supersedes`), drops figures without a source, link or date, and writes the pull request text.
5. Commits to a new branch `okc-20/<date-time>`, opens a pull request, and emails REVIEWER_EMAIL_SET_IN_N8N. The repo's GitHub check validates the data on the pull request. Nothing is published until the pull request is merged.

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

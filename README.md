# OurKidsClimate: B.C. weather and climate disaster costs since 2000

Every B.C. flood, wildfire, heat event and storm since 2000 with a recorded cost. Insured payouts are kept apart from government recovery spending, and every figure links to its source and its change history.

Live at https://ourkidsclimate.ca since 2026-12-02, replacing the old comment-period tracker. Code: MIT; data: CC BY 4.0 (see Licence below).

## How it works

| Layer | What | Where |
|---|---|---|
| Data (source of truth) | Events, cost records, media scan, image credits | `data/events.json` |
| Lookups | Map regions → regional districts; B.C. CPI table | `data/regions.json`, `data/cpi-bc.json` |
| Evacuations | B.C. Historical Orders and Alerts, de-duplicated (one row per order or alert area, 2017 onward). Written by n8n OKC-22 or `node scripts/update-evacuations.mjs`; never edit by hand | `data/evacuation-areas.csv` → grouped and linked to cards by `src/lib/evacuations.js` |
| Checks | Data rules (every figure needs a source, revisions point to what they replace, etc.) | `src/lib/core.js` → `npm run validate`, `npm test`, `.github/workflows/check.yml` |
| Site | Astro, static output | `src/pages`, `src/components` |
| Downloads | `/data/events.csv`, `/data/costs.csv`, `/data/evacuations.csv`, `/data/events.json`, `/sitemap.xml` | built from the same data at build time |
| Hosting | Cloudflare Workers (static assets), rebuilt on every push to `main` | `wrangler.jsonc` |

**Weekly evacuation refresh (n8n OKC-22):** every Monday at 6:30am it downloads B.C.'s orders and alerts records, drops exact duplicates and commits `data/evacuation-areas.csv` to `main` only if something changed. No review: these are derived counts, not cost figures.

**Evacuations on cards:** a wildfire season card shows that year's wildfire orders; a flood or landslide card shows the groups within its months (a month's leeway); a single-fire card lists its B.C. Wildfire Service fire numbers in `"evacuation_fires": ["K61884"]`, and the season card then leaves those fires out. A flood or landslide card that a month's leeway would mix up with a nearby flood can set `"evacuation_window": ["2026-12-08", "2026-12-31"]`: only areas first ordered or alerted in that window are shown. Method and caveats: Methods page, "Evacuation orders and alerts".

**Weekly watcher (n8n OKC-20):** every Monday it scans the news, has Claude research anything new, and opens a pull request with proposed new events and revised figures for review. See `n8n/README.md`.

Map: `src/data/bc-map.json`, built by `node scripts/build-map.mjs` from B.C. open data (legal regional district boundaries plus the Northern Rockies, clipped to land with the Freshwater Atlas watershed groups, simplified with mapshaper). Re-run it only if boundaries or `data/regions.json` change; the output is committed.

## Editing the data

1. Make the change on a branch and open a pull request (n8n will do this automatically later).
2. The GitHub check runs `npm run validate`, `npm test` and a full build. Fix anything it reports.
3. Review the diff, then merge. Cloudflare rebuilds and publishes in about a minute.

Rules the check enforces:

- **Never overwrite a figure.** Add a new cost record and set `"supersedes"` to the id it replaces. The card then shows "How this figure changed".
- **A figure needs a source.** `amount_cad` stays `null` until it's checked; once filled in it needs `source_url` (https), `source_org`, `as_of` (YYYY-MM-DD) and a status of `preliminary`, `revised` or `final`.
- **Store dollars as reported**, with `dollar_year`. Inflation adjustment is calculated from `data/cpi-bc.json`; never type adjusted figures in.
- **Count money once.** Federal DFAA partly reimburses B.C. DFA. Record both if useful, but set `"in_total": false` on the one that would double count.
- **Regions** must be keys from `data/regions.json`.
- **Images** go in `public/img/events/`; Creative Commons images need `licence_url` and `source_url`.

### Cost record fields

```json
{ "id": "insured-2", "type": "insured | public", "program": "IBC / CatIQ",
  "amount_cad": 675000000, "dollar_year": 2021, "status": "preliminary | revised | final | to_verify",
  "as_of": "2022-02-01", "source_org": "Insurance Bureau of Canada", "source_url": "https://...",
  "supersedes": "insured-1", "in_total": true, "note": "Revised insured estimate" }
```

### Turning on inflation adjustment

Fill `data/cpi-bc.json` from Statistics Canada Table 18-10-0005-01 (British Columbia, all-items, annual average): every year from 2000, plus `base_year` (the latest complete year). The "… dollars" toggle switches on automatically once every year used by a checked figure has a value.

## Local development

```
npm install
npm run dev        # http://localhost:4321
npm test
npm run build      # validates data, then builds ./dist
```

## Hosting

- Cloudflare Worker `ourkidsclimate-costs`, built by Workers Builds from `main` (`npx wrangler deploy` after `npm run build`).
- Live at https://ourkidsclimate.ca since 2026-12-02 (custom domain moved from the old `ourkidsclimate` Worker; old-site paths redirect via `public/_redirects`).

## Licence

Code: MIT (see `LICENSE`). Data (`data/`, CSV and JSON downloads): CC BY 4.0 (see `data/LICENSE.md`); credit OurKidsClimate (ourkidsclimate.ca). Images keep the licences shown with each one.

## Credits

Data: Canadian Disaster Database (Public Safety Canada, Open Government Licence – Canada), Insurance Bureau of Canada / CatIQ releases, B.C. Gov News, Statistics Canada. Images: NASA (public domain) and Wikimedia Commons photographers under the licences shown on each card.

## Inflation (CPI)

`data/cpi-bc.json` is filled by `node scripts/update-cpi.mjs` from Statistics Canada's Web Data Service (B.C. all-items, annual Table 18-10-0005-01; monthly Table 18-10-0004-01 for a provisional current-year value). Run it each January after the new annual average is out (around Jan. 20), then commit. A figure from a year newer than the table uses the latest index value, so it never blocks publishing.

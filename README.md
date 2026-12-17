# FFFL Scenario Lab — 2026

FFFL's mobile-first dashboard runs on [GitHub Pages](https://ntriplett222.github.io/fffl-scenario-lab/). GitHub Actions collects and validates league data before publishing the snapshots used by the browser.

## Quick start

- Extract the ZIP, open `index.html` (the app, the hybrid) directly for an offline preview (the embedded snapshot is bundled), or run `python -m http.server 8000` in this directory and visit `http://localhost:8000` for full history/fetch behavior. `classic.html` only redirects to the app (`index.html`, keeping the `#` view id); the original app was retired, and `app.js` and `style.css` are kept as its source for the tests.
- The public site serves the files selected by the publication workflow. These include team names, scores, forecasts, and selected Front Office results. The workflow uses repository secrets for ESPN access and keeps raw reports out of the Pages build.
- Open in Safari or Chrome; add to Home Screen using the browser share/menu. Refresh pulls the published snapshot with a cache-busting query. Offline fallback refers to bundled or previously loaded data; this starter does not include an installable service worker.

## Weekly refresh

The [ESPN Refresh and Publish workflow](https://github.com/ntriplett222/fffl-scenario-lab/actions/workflows/espn-publish.yml) checks for rollover after ESPN advances the matchup period. It verifies all final scores, team records, and PF/PA before writing the weekly archive, canonical snapshot, offline copy, and current forecast. It also refreshes Front Office on that rollover. If Front Office remains on the prior week, inspect the run and use [Front Office Refresh and Publish](https://github.com/ntriplett222/fffl-scenario-lab/actions/workflows/front-office-publish.yml) to retry that report.

### Manual import when needed

1. In our weekly ChatGPT conversation provide: all six final matchup scores, the ESPN standings including PF and PA and odds, and the next-week team projections (rosters if lineup adjustments are useful). Attach the current canonical JSON or supply its GitHub URL. Keep finalized and projected scores distinct.
2. Export the next-week update template from **Data & Settings**. Fill it from the verified inputs and review score discrepancies and any lineup adjustments.
3. Select **Preview weekly JSON** in **Data & Settings** to verify the packet in your local tab.
4. Save the filled packet, e.g. `weekly-update.json`, then run from the repository root:

   ```sh
   node scripts/import-week.mjs /path/to/weekly-update.json --dry-run
   node scripts/import-week.mjs /path/to/weekly-update.json
   node scripts/validate.mjs
   git diff
   git add data
   git commit -m "Publish finalized weekly results"
   git push
   ```

5. The importer validates the base week, all six scheduled pairings, actual scores, all 12 independent standings records and PF/PA totals. It creates an archived snapshot, refreshes canonical JSON and bundled offline data, and updates the archive selector. Existing archives cannot be overwritten by the weekly append flow. The CI workflow verifies consistency after a commit; use a pull request with required checks if desired for pre-merge protection. Pages republishes from `main`.

### Prompt to reuse each week

> Update FFFL Scenario Lab from the attached canonical snapshot and new ESPN scoreboard, standings and roster projections. Treat only confirmed completed matchups as actual. Fill the next-week packet using stable team IDs and existing schedule orientation. Reconcile all 12 records, PF and PA against the independent standings. Keep raw starter projections and adjusted projections separate; explain each adjustment, flag missing inputs, and set projections to null if unavailable. Do not fabricate data or modify earlier weeks. Return a validated JSON packet plus a short summary of discrepancies and assumptions.

## Views

- Playoff picture: coherent expected-score bracket, odds, actual standings and upcoming games.
- CFP rankings: current all-play, SOR surplus, PF and previous-week trend using a consistent formula.
- Team lab: simulated seed distribution, most common record, pivotal game, conditional odds, rooting guide and Jerk Role.
- What-if lab: lock any upcoming winner or enter scores, inspect resulting seeds, and recalculate conditional odds; export/import personal scenarios separately from official data.
- Results: finalized scores and remaining schedule.
- Updates: import and preview weekly JSON, review input assumptions, export snapshot or template; archive selector for weekly history.

## Model v1

All standings and seed calculations derive from the schedule and finalized scores, not handwritten summary tables. The two division winners get seeds 1–2 ordered by record then PF, the five best remaining teams get seeds 3–7, seed 1 receives the bye. Exact matchup ties count half a win (assumption; confirm league settings); identical season record AND PF use stable team ID as a provisional last tiebreaker (unknown official secondary rule). Model probabilities are fixed-seed 20,000-run independent historical-score resampling; for the next week, historical score deviations are centered around a 50/50 blend of historical mean and adjusted lineup projection. Later weeks are historical only. Winner locks sample conditional scores (bounded rejection with a minimal-margin fallback); exact score locks are deterministic. The illustrative bracket uses expected scores and is not the most probable joint outcome. Best/worst are observed simulation ranges, not exact mathematical bounds. No injuries beyond screenshot-derived adjustments, correlations, or live ESPN API. This starter uses explicit revised lineup estimates, not the exact inputs of the previous 300,000-run graphics; expect some probability differences. Every displayed figure is recalculated from the same inputs. CFP formula (v1.2, restored original infographic methodology): 40% all-play win rate, 30% SOR surplus per week, 20% PF per game, 10% actual win rate. Min-max normalize ALL four components across the league, with 0.5 for constant components. SOR expected wins exclude both teams in each matchup (10 neutral teams). Projected final CFP ranking uses expected final metrics under the app’s independent historical-score distributions and next-week projection blend; not playoff seeds. Trend re-evaluates prior completed week using same formula. Jerk Role when either modeled or ESPN odds below 75%, own playoff gain under 10 pp and opponent relevant postseason odds loss ≥10 pp. Rooting guide compares each game's outcome independently, not a guaranteed joint path.

## Files

`index.html` (main app), `classic.html` (a redirect to `index.html`), `hybrid-preview.js`, `hybrid-preview.css` and the other `hybrid-*.js` scripts (the hybrid), `style.css`, `app.js` (the original app's source, kept for the tests; nothing loads them), `engine.js`: shared dashboard and engine. `data/season-2026.json`: canonical snapshot through the latest finalized regular-season week. `data/espn-current.json`: current forecast inputs. `data/front-office.json`: published management reports. `data/history/`: archive and index. `data/embedded.js`: offline copy. `scripts/import-week.mjs`: append and validate. `scripts/validate.mjs`: consistency checks. `.github/workflows/validate.yml`: CI. The 2026 season is the initial supported season; new season rollover and playoff rounds are outside v1.

## v1.1 — Playoff Machine and trend history

- What-if Lab now uses one-tap team winner buttons, explicit week tabs for every remaining regular-season week, an immediate projected bracket and seed table, and a mobile sticky team/seed/odds panel with week switching and a Full standings toggle. Selections persist across week tabs. Reset all or clear the active week. Exact-score and tie choices are optional; click Apply scores after entering both values.
- Expected-score favorites are not necessarily the same as highest win probability. Winner-only selections enforce the chosen outcome for the illustrative bracket with estimated scores, not guaranteed season PF tiebreakers. Conditional odds update automatically using 10,000 fixed-seed samples in a Web Worker; unmodified baseline remains 20,000. Offline/no-worker fallback uses 5,000 samples. Unselected matchups remain modeled.
- CFP trends show the previous rank and the four most recent completed weeks recalculated with a consistent formula. Weekly snapshot comparison adds prior/current ESPN odds, records and PF added. Week 11 is restored with independently checked records/PF/PA and ESPN odds; Week 12 lineup projections were not available, so the archived Week 11 model is historical-only and is not the original simulation.
- Install the v1.1 patch by uploading its **contents** to the existing repository root, overwriting the included files. Do not replace the canonical season file, embedded snapshot, validation workflow or existing Week 12 archive. Check Actions, then refresh the hosted app.

## v1.2 — CFP parity correction

Restores the original Python infographic calculation. Existing season data, archived ESPN odds, playoff simulation and What-if Lab are unchanged. Historical rankings are recalculated with one consistent formula. CI includes exact-score regression fixtures for Weeks 11 and 12; no weekly data edit needed. Projected ranks may differ from prior graphics because the app uses revised lineup projections and fractional ties.

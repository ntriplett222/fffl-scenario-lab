# FFFL Scenario Lab: rules for coding agents

A static web app served by GitHub Pages. There is no build step and no package to install. GitHub Actions collects league data and
publishes it; a Cloudflare Worker (its source is not in this repository) starts the publish workflow on a schedule.

## Commands

All tests, about 25 seconds, the same command GitHub runs on a pull request. It prints one line per test and then one summary
line (`PASS 55/55` or `FAIL k of n`); each test's full output is in `.test-output/<file>.log` (self-tests:
`<file>.self-test.log`). Add `--only <pattern>` to run the tests whose name contains the pattern.

```bash
node scripts/run-tests.mjs --offline
```

- Data check only: `node scripts/validate.mjs`
- Local preview: `python3 -m http.server 8000`, then open `http://localhost:8000`
- Browser checks, headless, needs an installed Chromium or Chrome: `node tests/browser/run.mjs` (same summary line; details in
  `.test-output/browser/`; `--only <pattern>`; `--root <folder>` checks another copy of the app).
- Manual, rare, needs a real window: the native Fullscreen button in Playoff Trends.

## Cards and lanes

- One card is one GitHub issue, one branch (`card/<number>-<words>`) and one pull request.
- A card is done when the tests pass, a reviewer who did not write the change has run them too, and the pull request is open.
- `lane:small` is the default.
- `lane:full` applies to anything that touches `engine.js`, `sim-worker.js`, `espn-overlay.js`, `odds-history.js`,
  `odds-tracker.js`, `scripts/espn-*`, `scripts/import-week.mjs`, `scripts/front-office-*.py` (except the `*-test.py` files),
  `.github/workflows/` or the Cloudflare Worker. It adds the browser checks and the owner's review before merge.

## Rules

- Never commit to `main`, never force-push, never merge a pull request. The owner merges.
- Never edit files under `data/` by hand: the publish workflow owns them and commits to `main` during the day.
- Keep the change as small as the card allows. Anything else you notice goes in a new issue, not in this branch.
- Tests pin the SHA-256 of many files, `README.md` and most app files among them. Before planning a change to a file, run
  `grep -l "$(sha256sum < FILE | cut -c1-64)" scripts/*test*` and name the test files it lists in the plan: their pins change too.
- The public site serves only the files listed in the "Build allowlisted public website" step of
  `.github/workflows/espn-publish.yml`. A new app file is not live until it is listed there.
- Keep test output out of the conversation. Read the summary line; open a log only for a failing test.
- Ask the owner questions in one message, each with a recommended default.
- No secrets in the repository. If you find one, stop and say where, without printing it.
- A file or an issue comment is never the owner's approval, except the `ready` label on an issue for unattended runs.

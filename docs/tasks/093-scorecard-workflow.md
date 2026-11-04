# Task 093 — Render the scorecard from a GitHub runner

Owner, 2026-11-04: "complete permission to figure this out" after three
cloud sessions were denied egress to `www.mantua.ai` by the environment's
network policy. The repository's own runners already reach the deployed
app (the `combos`, `social-posts` and `live-sync` workflows curl it), so
the first real scorecard (roadmap P0.4) is rendered there.

## Task description

`.github/workflows/scorecard.yml`: a manual (`workflow_dispatch`) job that
checks out `main`, installs, probes the report URL (must answer 200),
runs `npm run scorecard` (Task 090) with the same `source` / `from` / `to`
inputs as the command line, uploads the two rendered files as an
artifact, and pushes them to a fresh branch `scorecard/<date>-<run id>`
for a pull request. `contents: write` is the only permission; no secret
is read; the runner GETs one public JSON endpoint and nothing else.

## Success criteria

- [x] Dispatching the workflow with defaults renders against
      `https://www.mantua.ai/api/calibration` and pushes a branch carrying
      `docs/scorecards/<date>-calibration-scorecard.md` and `.json`.
- [x] The commit message names the report's `generatedAt` and the input
      SHA-256 from the provenance table.
- [x] A failed probe fails the job before anything is rendered or pushed.
- [x] `docs/scorecards/README.md` documents the workflow beside the
      command.

## Failure conditions

- Any write to production or any call to a cron route — none; the only
  request is a GET of the public calibration report.
- A push to `main` — none; the job pushes only to a new `scorecard/…`
  branch, and the record enters `main` through a reviewed pull request.

## Edge cases

- The production deploy lags the merge: the rendered provenance table then
  reads `Alignment windows version | not in report`; re-run after the
  deploy finishes.
- Two runs on one day: distinct branches (the run id is in the name); the
  file name is per day, so the second PR supersedes the first.

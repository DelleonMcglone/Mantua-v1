# Runbook — shadow mode, promotion, rollback, kill switch (Task 010)

The slot is **NFL win probability** (`nfl-win-probability`). Every command
below runs from the repo root and appends one event to the lifecycle log.
Run against production with the production `DATABASE_URL` (test-mantua's
Neon, endpoint `ep-old-bread-…`; see the incident runbook for where it
lives). An invalid command is refused and nothing is written.

## See where things stand

```bash
npm run lifecycle -w @mantua/server -- status
```

It prints what the slot serves, every model's state and the last event.

## Start a model in shadow

1. **Freeze the version.** Use the recorded version, `registry version +
code hash`, the string the live recorder writes in `model_version`.
2. **Register it, then enter shadow:**

```bash
npm run lifecycle -w @mantua/server -- register model=<name> version=<version> actor=<you> reason="<why>"
```

```bash
npm run lifecycle -w @mantua/server -- enter-shadow model=<name> version=<version> frozenHash=<code hash> actor=<you> reason="<why>"
```

3. **Make sure the hourly recorder writes it.** Every model the recorder
   builds is already recorded. A new model also needs code in
   `server/src/scripts/live-families.ts`, and that code change is a new
   version.

### New version

Any change to a candidate's code or parameters records a new version. The
weekly report raises an `unregistered-version` alert when this happens.

- **Its own record.** Register and enter shadow for the new version. It
  gets its own record, never pooled with the old one.
- **Close the old one.** Retire the old version when it stops recording.

## Read the weekly report

- **Where it runs.** The `shadow-report` workflow runs Tuesdays 13:00 UTC
  and uploads `shadow-report-<run id>`.
- **Run it by hand:**

```bash
npm run shadow:report -w @mantua/server -- out=../shadow-report explain=1 data=../.nflverse-cache
```

What the report shows:

- **Alerts.** Fix critical ones first (below).
- **Production check.** The automatic-demotion test over the production
  model's last 200 games.
- **Each candidate:**
  - the criteria result: interim, recommended, or not;
  - per decision time: scored games against the 849 needed, coverage, run
    failures, log loss and calibration slope with intervals, paired log
    loss against production and against the market, production against
    the market, closing line value, the 80+ favourite bias, disagreements
    with production (the largest labelled by Task 009), and run health.

Every number is **interim** until 849 scored games per decision time and a
full season. Do not act on interim numbers.

## Alerts

| Alert                                           | What to do                                                                                                                                                                                    |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run-failed` / `repeated-failures`              | Open the `calibration-live` run log for the model; the error is in `shadow_runs.error`. A repeated failure on a candidate does not affect production. Fix and let the next hourly run record. |
| `slow-run`                                      | Check the run's latency; a model over 10 minutes is cut off by its timeout.                                                                                                                   |
| `input-errors`                                  | A due game had no input (most often no consensus for the synthesis). Check the `odds:incremental` step of the same run.                                                                       |
| `calibration-drift`                             | Read the candidate's last 100 games in the report. A warning, not a decision.                                                                                                                 |
| `worse-than-production`                         | Early warning only. Nothing changes automatically for a candidate.                                                                                                                            |
| `unregistered-version`                          | See "New version".                                                                                                                                                                            |
| `production-severe`                             | The automatic demotion fired (below).                                                                                                                                                         |
| `production_slot_market_consensus` (ops alerts) | The slot serves market consensus: kill switch, demotion or no approved model. See "Restore production".                                                                                       |

## Promote a candidate (owner only)

1. **The report says so.** The weekly report must say "promotion
   recommended". Its run id is the evidence.
2. **A serving implementation.** The model needs one in
   `server/src/lib/lifecycle/serving.ts` (today the deployed estimator
   and `v_adjustments` have one). Building one is a code change, reviewed, and it
   must leave the frozen version unchanged.
3. **Run it yourself, at a terminal.** The command validates the
   transition, then asks you to type the exact statement. It refuses to
   run without an interactive terminal, so an agent can prepare the
   evidence but cannot approve:

```bash
npm run lifecycle -w @mantua/server -- promote model=<name> version=<version> actor=<you> reason="<why>" evidence=<shadow report run id>
```

4. **The old model stays in shadow.** The previous production model
   moves to shadow, keeping its record, so it can be restored.

### A model the request cannot compute (`v_adjustments`)

The estimator runs inside a request. The quarterback-aware model does
not: it is a walk-forward fit over ten seasons of play-by-play. So it is
served from a stored forecast instead (built 2026-11-30 at the owner's
request, `lib/lifecycle/serving-forecast.ts`):

- The hourly `calibration-live` workflow ends with `serving:refresh`. It
  does nothing unless the lifecycle log names a store-served model as the
  slot's production model. Then it builds the model with the same frozen
  code that records its scored forecasts and writes its current forecast
  for each game of the next eight days to `model_serving_forecasts`
  (migration 0059), at least every 12 hours and again inside each game's
  final day and final hour.
- The serving path shows that number before kickoff. It falls back to the
  market consensus, saying why, when there is no stored forecast for the
  game, the forecast is more than 36 hours old, the game has moved, or
  the game has kicked off (the model has no in-play version).
- The stored forecast is a cache of what the model says now. The scored
  record stays in `live_model_forecasts`, written once per decision time.
- The refresh refuses to write when the checked-out code is not the
  registered version, and `frozen-versions.test.ts` fails CI if a change
  would move that version.
- No per-factor breakdown is shown for this model, no action is
  suggested from its gap, and its gap is never called a qualified edge:
  its track record is in the live store, not the forecast ledger.

To see what it would serve without changing anything, run the
`serving-preview` workflow: it prints the model's forecast for each
upcoming game beside the forecasts already recorded for it.

What still stands between this model and users, none of it changed by the
build:

1. **Promotion** is the owner's typed approval (above). The pre-registered
   criteria (`docs/shadow-promotion-criteria.md`) say no promotion before
   849 scored games at each decision time and one complete season.
   Promoting earlier needs a new version of that file, with the reason,
   approved in the decision log.
2. **The kill switch** (D-178) is on. Promotion does not lift it.
3. **Restore** lifts it, and is refused until the production model passes
   the D-179 check on its own scored record.

## Roll back

One command restores the previous production model, logged. No new
approval is needed, because that model was approved before:

```bash
npm run lifecycle -w @mantua/server -- rollback actor=<you> reason="<why>"
```

## Kill switch

This falls back to market consensus at once:

```bash
npm run lifecycle -w @mantua/server -- kill actor=<you> reason="<why>"
```

- **How fast.** Every serving instance rereads the slot within 60
  seconds.
- **What users see.** The market's probability, with "No approved
  production model is active for NFL win probability: this is the market
  consensus." The estimator's evidence and suggestion are not shown, and
  there is no edge, so trades are not suggested.
- **The alert.** `/api/ops/alerts` turns critical until production is
  restored.

- **Against production, without the connection string.** If your local
  `.env` is not the production database, the command above changes the
  wrong log. Run the `lifecycle-kill` workflow from the Actions tab: it
  runs the same command with the repo's `DATABASE_URL` secret. Only the
  repository owner can start it, it asks for a typed confirmation, and it
  can only turn the switch on.
- **By decision, not only in an emergency.** Since D-178 (2026-11-26) the
  owner may keep the switch on as the standing choice: Mantua shows the
  market consensus until a model earns promotion. The estimator's scheduled
  checkpoints and the hourly recorder keep scoring it. User views are not
  written to the forecast ledger while the switch is on.

### Restore production

Run this yourself at a terminal (you type the exact statement):

```bash
npm run lifecycle -w @mantua/server -- restore actor=<you> reason="<why>"
```

**The restore rule (D-179, owner 2026-11-29).** The command first checks
the model it would put back, on that model's own scored record at both
decision times, and refuses (writing nothing) unless all three hold:

1. at least 30 scored games the market made an 80%+ favourite;
2. no bias on those favourites: the interval of forecast − outcome
   includes 0, so they are rated neither too low nor too high;
3. log loss not worse than the sportsbook consensus at the same decision
   time (difference at most +0.002).

To see the evidence without changing anything:

```bash
npm run lifecycle -w @mantua/server -- restore-check
```

Like every lifecycle command, both read the database your `.env` points
to. Changing the rule is an owner decision, recorded like D-179. The
`restore-check` workflow runs the same command against production with
the connection forced read-only.

Beside each bias the check prints two reference figures that are not
part of the rule:

- **the sportsbook on the same games.** When it is as negative as the
  model's, the favourites won more often than anyone priced, and the
  bias says little about the model.
- **model minus sportsbook on those favourites.** How far below the
  sportsbook the model rates them. It needs no outcomes, so it settles
  long before the bias does.

It then prints the same evidence for every shadow model, for comparison
only. A restore never serves a shadow model.

**Why a model sits below the sportsbook on these games.** The band is
chosen by the sportsbook's price, so it holds the games where that
week's information (who starts at quarterback, who is out) pushed the
price to an extreme. A model without that information rates them lower,
even when it is honest about its own strong picks. On 4,809 games with a
closing moneyline from 2008 to 2025 a results-only rating was 8 points
low on the sportsbook's 80%+ favourites (513 games) and unbiased on its
own (324 games), and a rating built from each team's earlier closing
lines was no closer. Stretching the forecasts removes the gap only by
making the model overconfident on its own strong picks. To reproduce:

```bash
npm run benchmark:favourite-source -w @mantua/server -- <path to nflverse games.csv>
```

## Automatic demotion

The weekly report checks the production model's last 200 scored games at
each decision time. Thresholds are in `docs/shadow-promotion-criteria.md`:

- log loss more than +0.10 above the market, with a lower bound above
  +0.05; or
- a calibration slope interval entirely outside [0.5, 2.0].

When it fires, the workflow appends a `demote` event:

- the slot serves market consensus;
- the model moves to shadow;
- the job fails, so you are emailed.

Nothing replaces the model automatically. To bring it back after
investigating, promote it again with your approval. Rollback is refused
after a demotion.

## Where things are

- **Recorder cadence (on-time runs, cron-job.org trigger):**
  `docs/runbook-live-recorder.md`.
- **Lifecycle log:** `model_lifecycle_events`, append-only. State is
  replayed from it, never stored.
- **Run log:** `shadow_runs`, append-only.
- **Shadow forecasts:**
  - `live_model_forecasts` (Task 006), with `inputs.snapshotId` and
    `inputs.runId`;
  - shadow Elo in the forecast ledger (`source = shadow_elo`), paired with
    the estimator's `checkpoint` rows.
- **Code:**
  - `server/src/lib/lifecycle/`;
  - the recorder: `server/src/scripts/calibration-record-live.ts` and
    `live-families.ts`;
  - the report: `server/src/scripts/shadow-report.ts`;
  - the CLI: `server/src/scripts/lifecycle.ts`.

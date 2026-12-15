# Data sovereignty: implementation gap analysis and phased migration plan

Written 2026-12-14 against `main` at `f27bb20`, in answer to the owner's
"Data Sovereignty & Proprietary Intelligence Strategy" (section 12,
implementation guidance: inspect the repository, schema, scheduled jobs,
provider integrations and model pipeline, then produce a gap analysis and a
phased migration plan).

This is an inventory and a plan. Nothing was changed in the product, the
database or any provider integration to write it. It is not a legal review:
where it says what a provider's terms allow, it is quoting what the
repository's own decision log and terms readings recorded.

## 1. Summary

Mantua is further along than the strategy assumes in three places and
behind it in four.

Already in place:

- **Forecast registry.** Every NFL forecast is recorded in append-only
  tables the database itself protects (triggers refuse update and delete):
  `forecasts` (0033) and `live_model_forecasts` (0040). Each row carries the
  model version, the inputs and the market price at the same moment.
- **Model registry, promotion and rollback.** `model_lifecycle_events`
  (0041) is an append-only registry replayed into state. Promotion criteria
  are predeclared (`docs/shadow-promotion-criteria.md`) and coded
  (`server/src/lib/lifecycle/criteria.ts`). Rollback, restore and a kill
  switch exist.
- **Evaluation discipline.** Market benchmark, walk-forward, a sealed
  2006 to 2009 holdout with an access log, Brier, log loss, calibration,
  closing line value, attribution, seeded bootstrap, and as-of joins that
  separate snapshot time, publication time and ingestion time on the odds
  history.

Behind the strategy:

1. **No data rights and IP registry.** Rights are recorded per decision
   (D-102, D-129, D-139, D-152, D-164, D-166, D-168, D-182) and in
   `docs/sources/research-sources.md`, but there is no single register per
   source of what may be stored, trained on, derived, redistributed or
   transferred. Two entries conflict today (nflverse, see 3.1).
2. **Sports history is overwritten, not accumulated.** `events`, standings,
   rosters, player stats and team records are upserted in place. A corrected
   score replaces the old one. Past standings are lost on every sync. The
   raw ESPN and Sportradar responses are not kept.
3. **The models' training inputs are not held by Mantua.** Features are
   computed on the fly from nflverse CSV files fetched from a moving GitHub
   release. There are no stored feature rows, no pinned dataset snapshot and
   no scheduled candidate training.
4. **Everything proprietary is NFL only.** Seven other league families have
   schedules and standings, and nothing else: no market prices, no
   forecasts, no outcomes ledger.

The largest risk in the strategy's own terms is item 1, then item 2: the
company cannot show a buyer what it may do with each dataset, and the
history a competitor "cannot retroactively reproduce" is, for sports facts,
not being kept.

## 2. What exists today, by strategy section

### 2.1 Data assets (strategy section 6)

| Strategy asset              | Today                                                                                                                                                                                                                                | State                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Sports Historical Dataset   | `events`, `league_seasons`, `league_standings`, `teams`, `players`, `injuries`, `team_records`, `game_plays`, `canonical_games`; `schedule_changes` logs start and status changes                                                    | Partial. Current state only, overwritten in place; play-by-play and injuries keep history       |
| Market Intelligence Dataset | `raw_odds_snapshots`, `no_vig_probabilities`, `consensus_probabilities`, `odds_snapshot_fetches` (The Odds API); `market_observations` (ESPN book); `venue_*` (Polymarket, flag off); `market_prices`, `market_fills` (Mantua's own) | Strong for NFL moneylines; nothing for other leagues                                            |
| Feature Store               | None. Features are recomputed from nflverse files each run                                                                                                                                                                           | Missing                                                                                         |
| Forecast Registry           | `forecasts`, `forecast_outcomes`, `live_model_forecasts`, `live_model_outcomes`                                                                                                                                                      | In place, NFL only                                                                              |
| Model Registry              | `model_lifecycle_events`, `shadow_runs`, `docs/vault/frozen.json`, `docs/synthesis/registry.json`; weights are committed source files                                                                                                | In place; weights are versioned by code hash, not stored as registry artifacts                  |
| Calibration Dataset         | Live ledger plus hourly scorecards and weekly reports; run records in `docs/benchmarks/`                                                                                                                                             | In place                                                                                        |
| Agent Intelligence Dataset  | `decisions`, `trade_calls`, `theses`, `trade_previews`, `assistant_turns`, research tables, `chat_messages`                                                                                                                          | In place; `chat_messages` has no model or prompt version                                        |
| Execution Dataset           | `market_fills`, `ledger_events`, `pnl_records`, `paper_sim_*`, `exposure_snapshots`                                                                                                                                                  | In place; small, since the paper and live pilots are owner-gated                                |
| Research Dataset            | `research_runs`, `research_records` (hash and short excerpt, never full text), `research_findings`; `usage_events` (anonymous counts)                                                                                                | In place; "consented user research" has no consent record because nothing per-user is collected |

### 2.2 Collection cadence (strategy section 4)

| Data                       | Strategy                  | Today                                                                                                                | Gap                                                           |
| -------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Schedules                  | Daily                     | Daily for every league, plus a five-minute live pass                                                                 | None                                                          |
| Team and player statistics | After each game           | NFL play-by-play on the live pass; team records daily; no per-game player box scores stored                          | Player and team game stats                                    |
| Injury reports             | 30 to 60 minutes          | Once a day (`sports-sync`); the two-hourly research run is a separate, switched job                                  | Cadence                                                       |
| Market prices              | 1 to 5 minutes            | One ESPN book every 5 minutes; multi-book odds hourly; Polymarket only in switched game windows; Kalshi not recorded | Multi-book cadence; depends on rights and cost                |
| Mantua forecasts           | Every model execution     | Chat forecasts on every run; model forecasts at kickoff minus 24 h and minus 1 h                                     | By design (two predeclared decision times); see 4, decision 5 |
| Outcomes                   | On confirmation           | Daily resolution sweep, hourly calibration outcomes                                                                  | Minor                                                         |
| Calibration metrics        | Daily and weekly          | Hourly scorecards, weekly reports                                                                                    | None                                                          |
| Candidate training         | Weekly                    | None scheduled; fits are hand-run npm scripts                                                                        | Missing                                                       |
| Model evaluation           | After each resolved event | Weekly shadow report                                                                                                 | Cadence                                                       |

Request-driven reads that never reach storage: depth charts and rosters in
chat (30-minute cache), weather, Polymarket and Kalshi prices shown in chat
and the comparison page (60-second cache), token prices.

### 2.3 Ingestion hygiene (strategy section 4)

- Idempotent keys, retries and backoff exist on every main path.
- A fetch log exists only for odds (`odds_snapshot_fetches`), and it has no
  status or error column, so a failed call leaves no row. The ESPN and
  Sportradar paths have no persisted fetch log; freshness lives in memory.
- "Preserve corrections" holds for venue data, the ledger and schedule
  times. It does not hold for scores, standings, rosters, stats, the
  nflverse schedule spine or recomputed consensus rows.
- Several tables are append-only by convention only, with no trigger:
  `schedule_changes`, `market_observations`, the `venue_*` tables,
  `game_plays`, `paper_fills`.

### 2.4 Model learning loop (strategy section 5)

| Step                                   | Today                                                                                                                             |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Record pre-event forecasts             | Done; the database refuses a model forecast at or after kickoff                                                                   |
| Resolve and evaluate                   | Done; weekly, not per event                                                                                                       |
| Train candidates                       | Hand-run; no schedule                                                                                                             |
| Validate against production and market | Done (`benchmark/harness.ts`, paired log loss against both)                                                                       |
| Predefined promotion criteria          | Done; at least 849 games per decision time and a full season                                                                      |
| Rollback                               | Done                                                                                                                              |
| Point-in-time joins                    | Done for odds; nflverse inputs rely on file contents at fetch time                                                                |
| Isolated test set                      | Done; the 2006 to 2009 holdout has been evaluated once and is spent                                                               |
| Reproducible runs                      | Partial: seeded and hashed, but the nflverse input is a moving file, so a run can be re-verified only while the file is unchanged |

Standing result to carry into any plan: on the evidence so far no Mantua
model adds information beyond the closing line (Tasks 002 to 007), and the
kill switch has served market consensus since D-178. The strategy's rule
that "market consensus remains the benchmark" is already the operating rule.

### 2.5 Rights and IP (strategy sections 7 and 11)

| Item                                          | Today                                                                                                                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Per-source rights register                    | None. Closest: `docs/sources/research-sources.md` (enforced by `lib/research/approved.ts`), `docs/venues/README.md`, the Kalshi gate file, four terms readings in `docs/audits/` |
| Terms recorded on rows                        | Only venue rows (`terms_effective_date`, `quarantined_at`)                                                                                                                       |
| Licence file, package licence fields          | None; all three packages are `private`                                                                                                                                           |
| Open-source dependency licence inventory      | None                                                                                                                                                                             |
| Contributor IP assignment                     | Not in the repository                                                                                                                                                            |
| Privacy and terms                             | Drafts only in `docs/legal/`                                                                                                                                                     |
| Infrastructure ownership and recovery records | Runbooks exist; no account inventory                                                                                                                                             |

## 3. Findings that need a decision before any build

### 3.1 Source rights, as the repository records them

| Source                   | Used for                                                           | Recorded position                                                                                                               | Open point                                                                                 |
| ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| The Odds API             | Historical and hourly sportsbook moneylines                        | D-152: terms permit indefinite storage and model training                                                                       | Redistribution and transfer on acquisition are not recorded                                |
| nflverse                 | Schedule spine, closing lines, every model's training inputs       | D-129: "licence terms unverified, internal evaluation only until the owner confirms". `research-sources.md` says "open licence" | The two entries conflict. Everything in the model pipeline sits on this source             |
| ESPN site API            | All non-NFL schedules and standings; NFL fallback; one book's odds | D-168: approved for production by the owner, "no contract"; D-102 earlier: "no contract, no SLA, no licence"                    | No written terms. It is the only source for seven league families                          |
| Sportradar               | NFL primary when configured                                        | D-102: chosen as licensed primary; contract unsigned; the trial key failed 2026-11-23                                           | No licence in force                                                                        |
| Polymarket               | Recorded books (switched off), prices in chat                      | D-139, D-164, D-166: internal only, operator only                                                                               | Display of venue prices to users is flagged as an open question in `docs/venues/README.md` |
| Kalshi                   | Prices in chat; one price per paper fill                           | D-139, D-164: no storing, caching or benchmarking without written authorization; D-182 allows one price per paper fill          | Authorization file says `false`                                                            |
| National Weather Service | Stadium weather                                                    | Public domain                                                                                                                   | None                                                                                       |
| X, Reddit                | Posts in chat, nothing stored                                      | Reddit needs written approval for commercial use                                                                                | Owner paused social 2026-11-29                                                             |

The strategy's line "storing third-party data internally does not confer
ownership" applies most sharply to ESPN and nflverse: they are the two
sources with the least paper and the most data flowing through them.

### 3.2 Recommended infrastructure (strategy section 10)

The strategy proposes Python workers, Prefect, scikit-learn, XGBoost,
MLflow, DVC, Pandera and DuckDB. None is in the repository. The existing
stack is TypeScript on Postgres (Neon), with GitHub Actions and
cron-job.org as the scheduler, and it already implements the registry,
evaluation and promotion functions those tools would provide.

Recommendation: do not introduce a second language or MLflow now. The
strategy itself says to avoid unnecessary infrastructure at this stage. Two
additions are justified by real gaps:

- **Object storage with content-addressed files** for raw provider payloads
  and pinned dataset snapshots (Parquet or compressed CSV). Postgres is the
  wrong place for bulk raw payloads, and the plan is on Neon's Launch tier
  after a quota outage on 2026-10-19.
- **A snapshot manifest table** recording each stored file's hash, source,
  fetch time and rights entry. This gives dataset versioning and
  reproducible training without DVC.

Revisit Python only if a model family needs a library TypeScript lacks.

### 3.3 Scheduler reliability

GitHub's own schedule measured gaps of 98 to 398 minutes, so the frequent
jobs run from cron-job.org, which disables a job after repeated failures,
and Actions has been blocked by billing several times since 2026-11-25. A
continuous collection engine on this base will have holes. Any cadence
target in the plan should be measured (rows per expected interval), not
assumed.

## 4. Owner decisions needed

1. **nflverse terms.** Confirm the licence and resolve the conflict between
   D-129 and `research-sources.md`. Until then, snapshots of it are stored
   as restricted.
2. **ESPN.** Accept continued use without a contract for accumulation, or
   move non-NFL history to a licensed source. This sets whether raw ESPN
   payloads may be retained at all.
3. **Sportradar.** Sign, or drop it from the plan.
4. **Storage.** Approve an object store (Vercel Blob, or S3-compatible) and
   its cost.
5. **Forecast cadence.** Keep model forecasts at the two predeclared
   checkpoints, or record at every run. More rows do not add independent
   evidence, and the promotion criteria count games, not rows.
6. **Leagues.** Which league comes second for market prices and forecasts.
   The standing rule is that new-league cards are facts only, with no odds.
7. **First-party data.** Whether per-user research behaviour is ever
   collected. Today only anonymous counts are, and the privacy text is a
   draft.
8. **Legal review** of the register once drafted, and of IP assignment and
   repository licensing for the data room.

## 5. Phased migration plan

Each task is sized to one pull request, adds tables or files and removes
nothing, and reuses the named existing component. No task ingests from a
source whose register entry does not allow that use; that check is the
first thing built.

### Phase 1: accumulation (strategy P0)

| #   | Task                                                                                                                                                                                                                                                                                                                                                      | Reuses                                                                      | Done when                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1.1 | **Data rights and IP register**: `docs/data-rights/register.json`, one entry per source with the strategy's eight questions (commercial use, collection, permanent storage, training, derived data, redistribution, retention after termination, transfer), terms version, review date and the decision that recorded it; unknowns are written as unknown | `docs/sources/research-sources.md`, `docs/venues/`, the four terms readings | Every provider in 3.1 has an entry; a test fails when code references a source with no entry |
| 1.2 | **Rights gate in code**: one function every ingestion path calls with (source, use); refuses a use the register does not allow                                                                                                                                                                                                                            | `lib/research/approved.ts`, the Kalshi gate                                 | Kalshi and Polymarket gates read from the register; no behaviour change                      |
| 1.3 | **Fetch log for every provider call**: one append-only table with source, endpoint, requested and received times, status, row counts, payload hash, error                                                                                                                                                                                                 | `odds_snapshot_fetches` (add status and error)                              | ESPN, Sportradar and nflverse reads each leave a row, including failures                     |
| 1.4 | **Preserve corrections in sports history**: an append-only `event_observations` table written on every change to score, status or start time, with source and fetch id; `events` stays the current view                                                                                                                                                   | `schedule_changes`, `lib/schedule/store.ts`, `lib/sports/store.ts`          | A corrected final score leaves both values; no existing read changes                         |
| 1.5 | **Standings and roster history**: append a dated row when the content hash changes, instead of only rewriting                                                                                                                                                                                                                                             | `league_standings`, `standings-store.ts`                                    | Yesterday's table can be read back                                                           |
| 1.6 | **Raw payload retention**, where the register allows storage: content-addressed files in object storage, referenced from the fetch log                                                                                                                                                                                                                    | 1.1, 1.3                                                                    | A stored game can be rebuilt from its raw payloads                                           |
| 1.7 | **Pinned training inputs**: store each nflverse file the recorder reads, by hash, with a manifest row; training and replay read by hash                                                                                                                                                                                                                   | `scripts/input-snapshot.ts`, `.nflverse-cache`                              | A past benchmark run reproduces from stored inputs alone                                     |
| 1.8 | **Triggers on the convention-only tables** listed in 2.3                                                                                                                                                                                                                                                                                                  | Migration pattern from 0033 and 0040                                        | Update and delete are refused by the database                                                |
| 1.9 | **Coverage measurement**: a read-only report of rows per expected interval for each scheduled feed                                                                                                                                                                                                                                                        | `schedule-audit` workflow pattern                                           | Baselines exist for the strategy's KPIs in section 9                                         |

Already complete for this phase: every forecast and resolved outcome is
recorded, and timestamped market snapshots exist for NFL moneylines.

### Phase 2: proprietary intelligence (strategy P1)

| #   | Task                                                                                                                                    | Reuses                                                                            | Done when                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 2.1 | **Stored feature rows**: write the features each model actually consumed, per game and decision time, with the input snapshot hash      | `lib/adjust/features.ts`, `lib/models/indep-rows.ts`, `inputs` on the live ledger | Features for a past forecast can be read, not recomputed               |
| 2.2 | **Model artifacts in the registry**: store fitted parameters as hashed artifacts referenced from `model_lifecycle_events`               | `docs/vault/frozen.json`, `docs/synthesis/registry.json`                          | A registered version resolves to exact parameters without a checkout   |
| 2.3 | **Scheduled candidate training**: a weekly workflow that fits candidates on pinned inputs and writes a benchmark run; it never promotes | `adjust:run`, `models:run`, `benchmark/run-artifact.ts`                           | A run record appears weekly; promotion stays the owner's typed command |
| 2.4 | **Per-event evaluation**: score each game when it settles                                                                               | `calibration-live`, `shadow-report`                                               | Scores update at settlement, not weekly                                |
| 2.5 | **Injury cadence** to hourly in season, as history                                                                                      | `injuries`, `research-agents`                                                     | Status changes are timestamped within the hour                         |
| 2.6 | **Per-game team and player statistics** stored after each final                                                                         | `game_plays`, `events.team_totals`                                                | Box scores exist as rows for every final                               |
| 2.7 | **Model and prompt version on chat rows**                                                                                               | `forecasts.modelVersion`                                                          | New `chat_messages` rows are attributable                              |

A fresh holdout is needed before any new model family is judged: the
2006 to 2009 vault is spent. The prospective live ledger is the only
untouched evidence, and it grows by one NFL season a year.

### Phase 3: data independence (strategy P2)

| #   | Task                                                                               | Depends on                                               |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 3.1 | Serve chat's depth charts, rosters and injuries from storage instead of live calls | 1.4 to 1.6, rights for ESPN                              |
| 3.2 | A second source for non-NFL schedules and scores, with a comparison report         | Decision 2                                               |
| 3.3 | Multi-book prices at the strategy's cadence for the leagues chosen                 | Decisions 5 and 6, provider credits                      |
| 3.4 | Forecast and outcome ledger for a second league                                    | Decision 6, a market or reference price to score against |
| 3.5 | Sovereignty monitoring: the section 9 KPIs computed weekly from 1.3 and 1.9        | 1.9                                                      |

### Phase 4: commercialization (strategy P3)

Not planned in detail. It is gated by the register: only assets whose
entries allow redistribution or derived-data licensing can be offered, and
today no third-party source has a recorded redistribution right. The assets
with no third-party rights attached are the forecast ledger, calibration
history, lifecycle log, decision and execution records.

### Data room (strategy section 11)

Can be assembled from the repository now: decision log, forecast and
calibration history, model documentation, benchmark runs, runbooks.
Missing and not buildable by engineering alone: contributor IP assignments,
a repository licence position, signed data agreements with transfer
clauses, an account ownership inventory. An open-source licence inventory
can be generated from the lockfiles as a small task.

## 6. KPI baselines (strategy section 9)

None of the strategy's targets has a measured baseline today. What can be
said from the code:

| KPI                                            | Position today                                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Historical queries served internally           | Sports pages: yes. Chat depth charts, rosters, weather, venue prices: live calls. Not measured            |
| Forecasts permanently recorded                 | All NFL forecasts, in trigger-protected tables                                                            |
| Sources with documented usage rights           | Every source in 3.1 has a recorded position, none answers all eight questions, one conflicts; no register |
| Resolved events with complete training records | Not measurable until 1.7 and 2.1                                                                          |
| Critical feeds with redundant sources          | NFL slate: two. Non-NFL: one. Odds history: one                                                           |
| Reproducible training runs                     | Seeded and hashed; inputs not pinned                                                                      |
| External API cost per analysed event           | Not tracked; odds credits are logged per fetch                                                            |
| Company ownership of original platform IP      | Not evidenced in the repository                                                                           |

Task 1.9 produces the first baselines.

## 7. Limits of this document

- Written from the repository at one commit. Production row counts, flags
  and what is actually running were not read, except that the five-minute
  schedule pass was seen running on 2026-12-14 although
  `docs/multisport-schedule.md` still says it is not set up.
- Provider terms are as the repository recorded them on the dates given.
  None was re-read for this document.
- Task sizes and the phase order are proposals. The strategy's own horizons
  (0 to 3, 3 to 6, 6 to 12 and 12 to 24 months) are kept as its estimates.

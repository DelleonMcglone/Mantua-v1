# Mantua capability audit · 2026-12-22

GitHub main `aeff95e597d98393cea2edad3a944be0394273f2` (#575), also the proposal baseline. Local changes below are separate. Scope includes tracked source, fixtures, recorded operational decisions and a local read-only database report. No production queries, provider calls, holdout analysis, new research, venue recording or live changes. No deployment.

**4 fully verified, 20 partial, 0 missing, 12 blocked** across 36 requirements. Each row has one primary status. Partial means an implemented component with an open integration or verification gap. Missing means no matching end-to-end component found in this review. Blocked takes precedence when finishing needs external evidence, access or a decision. A passing unit test establishes only its tested behavior.

Paths below are relative to `server/src/lib` unless prefixed with docs or routes. In the test column, append `.test.ts`. These are related passing tests, including adjacent controls where the requested system is absent.

| ID       | Status   | Implemented evidence and remaining scope                                                                                                                                                                                                                                                     | Test                                                                                  |
| -------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| DATA-01  | Partial  | data-sources/rights.ts lists observed uses beyond the registry. Its read-only view cannot enforce every path. Reconcile processor and downstream uses with owner decisions.                                                                                                                  | data-sources/registry, data-sources/training-gate                                     |
| DATA-02  | Partial  | data-sources/event-coverage.ts and coverage-queries.ts now measure events, seasons and horizons. [Local findings](#data-02-local-coverage) show missing history tables. Production and external schedule completeness remain unknown.                                                        | data-sources/coverage-queries, data-sources/event-coverage                            |
| DATA-03  | Partial  | [History replay](#data-03-history-replay) adds 0091 and data-sources/history-at.ts. Schedule line hashes and cutoff checks passed in PostgreSQL. Deployment and coverage outside these two histories remain open.                                                                            | data-sources/history-at, schedule/line-history, sports/event-revisions                |
| DATA-04  | Partial  | [Feature materialization](#data-04-feature-materialization) implements versioned, rights-gated replay of pregame moneylines. No live source cleared for this use.                                                                                                                            | data-sources/features, data-sources/features-postgres                                 |
| DATA-05  | Blocked  | [Encrypted recovery drill](#data-05-encrypted-recovery-drill) passed locally with synthetic data. Production RPO, RTO, retention, access, monitoring and cloud recovery remain unverified.                                                                                                   | ops/backup-plan, .github/scripts/db-recovery-drill.sh                                 |
| DATA-06  | Blocked  | [Provider comparison](#data-06-provider-comparison) implemented locally. Evaluation and settlement rights, independent provenance, paired observations and actual costs remain outstanding.                                                                                                  | data-sources/provider-shadow, scripts/provider-shadow.ts                              |
| SPORT-01 | Partial  | [Workflow inventory](#sport-01-workflow-inventory) covers 17 competitions. Schedule, paper pricing, combo policy and settlement paths verified on fixtures. Production policy and live permissions remain unverified.                                                                        | schedule/workflow-parity, schedule/market-resolution, sports/ingest                   |
| SPORT-02 | Partial  | [Interaction parity](#sport-02-interaction-parity) aligns ticket selection and isolates Close links. Mocked browser flows passed. Live configuration, off-season in-play behavior and NFL opening-price policy remain outside verification.                                                  | client/src/features/markets/ticket-selection, client/e2e/parity-markets.spec.ts       |
| SPORT-03 | Partial  | [Multi-sport report](#sport-03-multi-sport-report) pairs market prices and recorded forecasts, reports calibration and liquidity, and bounds long position risk. Moneylines only. Synthetic verification, no approved live inputs.                                                           | benchmark/sport-metrics, data-sources/features-postgres                               |
| SPORT-04 | Verified | [Lifecycle fixtures](#sport-04-lifecycle-fixtures) cover 17 competitions and all six lifecycle states. Verification is limited to synthetic regression coverage.                                                                                                                             | schedule/league-lifecycle, client/e2e/schedule.spec.ts                                |
| QUANT-01 | Verified | [Research reconciliation](#quant-01-research-reconciliation) covers the committed registry, benchmark runs and experiment artifacts. All five holdouts remain spent.                                                                                                                         | experiments/reconcile, experiments/registry, scripts/reconcile-experiments.ts         |
| QUANT-02 | Blocked  | [Prospective protocol](#quant-02-prospective-protocol) drafted and fingerprinted. D-196 active. [Provider review](#evaluation-rights-review--2026-12-23) clears NFL consensus only. Independent review and registration remain open.                                                         | experiments/prospective-plan, scripts/prospective-preflight.ts                        |
| QUANT-03 | Partial  | [Horizon benchmarks](#quant-03-horizon-benchmarks) tested for two-way and three-way moneylines. Collection-window checks added. Kalshi standard terms exclude benchmark recording.                                                                                                           | benchmark/horizon-report, benchmark/sport-metrics                                     |
| QUANT-04 | Blocked  | [Specialist comparisons](#quant-04-specialist-comparisons) share the same market, time and complete cases in fixtures. Sportradar consent, specialist input rights and fresh cohort registration remain open.                                                                                | benchmark/specialist-panel, benchmark/horizon-report, scripts/specialist-preflight.ts |
| QUANT-05 | Verified | [Signal isolation](#quant-05-signal-isolation) verified on the current EV, sizing, portfolio and execution paths. Rollback and kill-switch regressions passed.                                                                                                                               | ev/signal, ev/read, agent/execution-gate, lifecycle/isolation                         |
| MKT-01   | Blocked  | docs/benchmarks/venue-gap-2026-12-08/preconditions.md records missing Kalshi authorization (#329 recorder). data-sources/rights.ts also flags Polymarket uses. Require current written scope.                                                                                                | venue-data/recorder                                                                   |
| MKT-02   | Partial  | [market-intel/equivalence.ts](#remaining-workstreams--2026-12-23) gives an equivalent, not equivalent or ambiguous verdict per dimension for all 17 leagues. Synthetic specs only. League, currency and Draw terms are caller-supplied. USD and USDC match with a note; pUSD matches neither |
| MKT-03   | Partial  | [market-intel/compare.ts](#remaining-workstreams--2026-12-23) returns net executable rows with fees from the costs module, labelled executable or reference. `loader.ts` reads stored Polymarket rows only. A Kalshi row cannot clear fees (rounds up).                                      |
| MKT-04   | Partial  | [market-intel/tool.ts](#remaining-workstreams--2026-12-23) checks venue rights before loading and labels restricted, stale, missing and partial rows. Not registered in any tool list, and nothing uses its loader.                                                                          |
| MKT-05   | Blocked  | paper-trading/engine.ts (027) models latency and resting orders. Two-venue persistence estimates require authorized paired recordings.                                                                                                                                                       | paper-trading/engine-taker, paper-trading/engine-rest                                 |
| PORT-01  | Partial  | [portfolio-intel/dependency.ts](#remaining-workstreams--2026-12-23) groups positions by event across venues and models exclusive outcomes exactly. The cross-sport fallback correlation is an assumption, not an estimate. No reader builds events from stored data.                         |
| PORT-02  | Partial  | [portfolio-intel/portfolio-view.ts](#remaining-workstreams--2026-12-23) builds one reconciled view whose parts sum exactly and refuses mixed paper and real accounts. Not called from any existing view or route.                                                                            |
| PORT-03  | Partial  | [portfolio-intel/optimizer.ts](#remaining-workstreams--2026-12-23) is a greedy constrained allocator that returns no action without an approved signal. Not a global optimum, never proposes hedges, and is not wired to any route or tool.                                                  |
| PORT-04  | Partial  | [portfolio-intel/change-analysis.ts](#remaining-workstreams--2026-12-23) compares proposed, current and no-action with stress, tail loss, concentration and hedges. Not registered as an assistant tool.                                                                                     |
| PORT-05  | Verified | [Optimizer validation](#remaining-workstreams--2026-12-23) covers 300 seeded instances, replay, sensitivity, insufficient data and non-executable output. Verification is limited to synthetic inputs.                                                                                       |
| EXEC-01  | Blocked  | docs/ops/readiness/activation-checklist.md (D-192) records 7 verified, 6 pending and 13 founder items. Security review, role separation, drills and current CI evidence remain open.                                                                                                         | ops/drill-core                                                                        |
| EXEC-02  | Blocked  | venue-data/adapter.ts (012) covers data only. No verified legal and jurisdiction-specific execution approval.                                                                                                                                                                                | venue-data/recorder                                                                   |
| EXEC-03  | Partial  | [external-exec-sim](#remaining-workstreams--2026-12-23) defines the adapter interface and one in-memory simulated venue with seven injected faults. No real venue, wire format or credentials. The interface is unchecked against any venue API.                                             |
| EXEC-04  | Partial  | [external-exec-sim/router.ts](#remaining-workstreams--2026-12-23) routes by size with fees, limits, expiry, partial fills and a no-trade outcome, in simulation. Greedy allocation. No contract-equivalence or risk-policy gating wired in.                                                  |
| EXEC-05  | Partial  | [external-exec-sim/executor.ts](#remaining-workstreams--2026-12-23) adds idempotency, an append-only order log, reconciliation and an emergency stop, tested over 400 seeded failure schedules. Durability is in memory only. Limits are inputs, not read from docs/risk/policy.json.        |
| AGENT-01 | Blocked  | docs/ops/testing/session-log.md (#575) records rejected Anthropic calls. Local classification below improves diagnostics. Account credits and recovery probe unverified. [Usage records](#model-usage-records-a9--2026-12-24) exist in code and feed a budget check, with nothing wired.     | analyst-failure (new)                                                                 |
| AGENT-02 | Partial  | [agent-infra/provider.ts and gated-model.ts](#remaining-workstreams--2026-12-23) define a provider-neutral interface with the inference gate applied first and no failover by default. Two in-memory fakes only. research-chat.ts is unchanged and remains provider-specific.                |
| AGENT-03 | Blocked  | model-eval/corpus.ts (B2/B3) validates references, quarantine and splits. Reviewed candidate-provider evaluation needs transfer approval.                                                                                                                                                    | model-eval/corpus                                                                     |
| AGENT-04 | Blocked  | B1 inventory and corpus establish dependencies. Rights, quality and cost evidence for model ownership remain outstanding.                                                                                                                                                                    | model-eval/corpus                                                                     |
| AGENT-05 | Partial  | [agent-infra/workflow.ts](#remaining-workstreams--2026-12-23) runs and validates a scripted research-to-monitor workflow against fake services. No real module or model is in the loop.                                                                                                      |
| AGENT-06 | Blocked  | [agent-infra/delegation-sim.ts](#remaining-workstreams--2026-12-23) proves policy, cap, revocation, stale-quote, confirmation and kill-switch refusals in simulation through the existing gate. Independent security review, live consent and founder approval remain outstanding.           |

## Implementation and verification

- The initial SPORT-04 increment added three synthetic checks per registry entry for NFL, NBA, WNBA, MLB, NHL, NCAAF, NCAAM, NCAAW, MLS, EPL, LaLiga, Bundesliga, Serie A, Ligue 1, Liga MX, UCL and UEL. The shared parser is exercised even for NFL, whose actual slate sync is separate. Empty schedule and absent prices, suspended-game freshness and out-of-order corrected finals are checked. No real league permissions inferred.
- AGENT-01 changes server/src/routes/analyze-chat.ts and analyst-failure.ts. A matching SDK 400 produces an operator billing log and a generic temporary outage SSE message. Other failures retain prior behavior. Two classifier tests cover recognition and false positives. No live request or HTTP integration test.
- No migration, new data transfer, credentials, production setting or activation. Revert the local change to restore previous behavior. Prioritize an owner-confirmed credit recovery check and a current authorized read-only coverage report before making operational claims.

Focused local run with Node 22.22.3 and existing workspace dependencies. 380 passed, zero failed or skipped, including 53 new cases. Full CI and production health remain unverified. Reproduce from repository root in Bash or zsh with dependencies installed.

```bash
cd server
export NODE_ENV=test DATABASE_URL=postgresql://localhost/test PRIVY_APP_ID=test PRIVY_APP_SECRET=test
node --import tsx --test src/lib/{scenarios/engine,paper-trading/{engine-taker,engine-rest},analyst-failure,ledger/ledger,lifecycle/serving,ops/drill-core,schedule/{league-lifecycle,espn-schedule},sports/{espn,event-lifecycle,feed-freshness,edge-qualification,agent-trade-guard},data-sources/{registry,coverage-queries,training-gate},odds/{as-of,report-coverage},ops/backup-plan,experiments/registry,benchmark/{harness,market-forecaster},forecast/{clv,autonomy-readiness},contract-spec/equivalence,venue-data/{cross-venue,executable,recorder},paper/{paper-external,paper-schedule-sides},exposure/correlation,sizing/slate,risk/drawdown,agent/{execution-gate,trade-simulation,untrusted},model-eval/corpus}.test.ts
```

## DATA-02 local coverage

2026-12-22, read-only local PostgreSQL. The existing server/src/scripts/coverage-report.ts produces JSON and Markdown. Run with a read-only session using `npm run coverage:report -w @mantua/server`. The local database is an older schema. These figures do not measure production or current feed health.

| Canonical NFL schedule | Games | Without pregame samples | Without samples ≥24 h before kickoff | Without samples in final hour |
| ---------------------- | ----: | ----------------------: | -----------------------------------: | ----------------------------: |
| 2025 regular           |   272 |                       0 |                                    0 |                             0 |
| 2025 postseason        |    13 |                       0 |                                    0 |                             0 |
| 2026 regular           |   272 |                     244 |                                  244 |                           272 |

These are stored schedule denominators including future games. A single mapped snapshot from any book or market satisfies the corresponding bucket. The final hour excludes exactly T−1h and kickoff. The 334,619 raw snapshots are separate from current event observations. Reconstructed forecasts do not count. No independent fixture list was used to identify games absent from the schedule itself.

The events table held 253 NFL and 4 WNBA rows, all ESPN, zero duplicate groups by league, team keys and start. No market_observations rows. The other 15 competitions had no stored event rows here. Missing league_seasons, event_line_history and event_revisions prevent season attribution on these rows, complete odds reconciliation and correction counts. Unavailable values stay null. Stale open records (started over a day ago) numbered 175 NFL and 4 WNBA. Recheck on an authorized current schema before treating them as ingestion defects.

## SPORT-01 workflow inventory

Each row describes code paths and synthetic tests. Schedule fetch is the sync mode in schedule/registry.ts. Local rows come from DATA-02. Blank production evidence confers no permission to activate, record, redistribute or trade.

| League     | Schedule and results | Local rows | Odds and paper sides | Analysis  | Live opening path | Combo  | Portfolio | Settlement   |
| ---------- | -------------------- | ---------: | -------------------- | --------- | ----------------- | ------ | --------- | ------------ |
| NFL        | NFL slate            |        253 | NFL two-way          | NFL tools | NFL planner       | Policy | Paper     | NFL tie void |
| NBA        | Month                |          0 | Two-way              | Facts     | Switch            | Policy | Paper     | Winner       |
| WNBA       | Month                |          4 | Two-way              | Facts     | Switch            | Policy | Paper     | Winner       |
| MLB        | Month                |          0 | Two-way              | Facts     | Switch            | Policy | Paper     | Winner       |
| NHL        | Month                |          0 | Two-way              | Facts     | Switch            | Policy | Paper     | Winner       |
| NCAAF      | Week                 |          0 | Two-way              | Facts     | Switch            | Policy | Paper     | Winner       |
| NCAAM      | Day                  |          0 | Two-way              | Facts     | Switch            | Policy | Paper     | Winner       |
| NCAAW      | Day                  |          0 | Two-way              | Facts     | Switch            | Policy | Paper     | Winner       |
| MLS        | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |
| EPL        | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |
| LaLiga     | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |
| Bundesliga | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |
| Serie A    | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |
| Ligue 1    | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |
| Liga MX    | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |
| UCL        | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |
| UEL        | Month                |          0 | Three-way            | Facts     | Switch            | Policy | Paper     | 90 min       |

- **Schedule and results.** schedule/espn-schedule.ts parses game results. schedule/chat-schedule.ts exposes facts and book lines for the 16 schedule leagues and explicitly excludes model picks. NFL follows the separate slate path. The NFL and WNBA type in sports/provider.ts does not define live league coverage. routes/cron-resolution.ts runs the NFL loop and a separate schedule settlement pass.
- **Markets.** schedule/market-switch.ts defaults to no schedule openings when unset. schedule/market-plan.ts requires recent prices. paper/paper-store.ts supplies the corresponding paper sides. The NFL planner in sports/ingest.ts can fall back to 0.5 without a feed probability. This is a parity difference to review under SPORT-02. No new fallback or market was enabled.
- **Settlement.** settlement-rules/rulebook.ts and schedule/market-settle.ts distinguish a winner including applicable overtime, a soccer draw at regulation, and a level non-soccer score requiring review. The schedule pass holds stale results and voids fresh postponements. schedule/market-resolution.ts checks stored and fresh results. Forecast availability or a listed market does not establish trading permission.
- **Combos and portfolios.** combos/combo-rules.ts accepts valid synthetic legs when included and rejects disallowed leagues. paper/paper-core.ts marks a simulated position and computes equity for every league. These checks leave real balances, venue availability, production allowlists, user eligibility and the full UI workflow unverified.

### Verification of this increment

299 tests passed, zero skipped or failed, across 19 focused files. This count overlaps the initial run above. The 35 new workflow tests cover the registry and two cases per league. The two new coverage tests check all 16 combinations of optional tables, including executing both generated sections in disposable PostgreSQL. Fixtures include duplicate events, corrected scores, a wrong-provider collision, a missing price, a season spanning January, and observations exactly at T−24h, T−1h and kickoff.

Server TypeScript passed after resolving the missing pinned @privy-io/node 0.43.0 from an isolated temporary installation. Existing workspace dependencies were left alone. No migration, permission or deployment change. Revert this increment to remove the new report sections and fixture checks.

To repeat with a disposable PostgreSQL instance, set COVERAGE_FIXTURE_URL to that test database. The integration case uses temporary tables in a rolled-back transaction and skips without the variable. Keep the read-only reporting connection separate.

```bash
cd server
export NODE_ENV=test DATABASE_URL=postgresql://localhost/test PRIVY_APP_ID=test PRIVY_APP_SECRET=test
node --import tsx --test src/lib/{data-sources/{event-coverage,coverage-queries},odds/report-coverage,schedule/{workflow-parity,league-lifecycle,chat-schedule,espn-schedule,line-history,market-plan,market-resolution,market-settle,market-switch},sports/{ingest,market-observations},paper/{paper-core,paper-schedule-sides,paper-external},combos/combo-rules,settlement-rules/rulebook}.test.ts
```

## DATA-03 history replay

Migration 0091_history_availability.sql records database insert time on new event revisions and schedule lines. This is an availability proxy. It cannot establish transaction commit time. Older rows retain null availability. data-sources/history-at.ts requires both observation and insertion by the cutoff and uses the highest revision ID to break ties. Unknown availability and unhashed lines are excluded. No source publication timestamp is inferred and no raw payload is added.

schedule/line-history.ts now records changes in kickoff even when normalized prices stay fixed. Hashes include provider, competition, event, book, kind, kickoff and normalized prices. Opening prices are unique within that identity excluding kickoff and prices. Update and delete triggers protect line rows. Concurrent identical current quotes can still race. No rights grants change. Other feeds, including raw vendor snapshots, remain outside this increment.

The isolated PostgreSQL test applied migrations 0081 and 0084, seeded legacy rows, applied 0091 twice and checked cutoffs, same-time revisions, reschedules, league boundaries and mutation refusal. Set HISTORY_FIXTURE_URL to a disposable PostgreSQL database for data-sources/history-at.test.ts. No migration ran on the configured application database. Deploy the migration before the updated writer. To roll back the application, retain the additive columns and history. Restoring the former cross-league unique index would first require checking for overlapping IDs.

The first fresh observation of a legacy event or current line now appends an eligible revision even if the content is unchanged. Repeat reads deduplicate. Existing opening lines remain unique and their original availability stays unknown. The database fixture exercises both writers, including the first unchanged read and the repeat. Strict replay is available to callers. Existing analytical consumers have not all migrated to it.

## SPORT-02 interaction parity

client/src/features/markets/ticket-selection.ts is shared by LeaguePage.tsx and schedule/SchedulePage.tsx. A Close link now supplies the direction and held quantity only for the matching event and outcome. On desktop the schedule ticket defaults to the first visible eligible market. Explicit choices never default to a different game. Mobile keeps its sheet closed until a tap or deep link. LiveGlance and the schedule row use the same game selection. ScheduleGameRow.tsx and the ticket require a live market price and a tradable status. Reference-only, closed and unsupported draw selections stay unavailable.

No activation or pricing policy changed. The NFL opening-price difference documented in SPORT-01 remains for owner review. Fixtures do not verify production permissions. WNBA, MLB, MLS and UCL were between seasons or rounds in the browser fixtures. Their active trading flows still need browser evidence. Reverting the client edits restores prior selection behavior independently of migration 0091.

### DATA-03 and SPORT-02 test evidence

- 312 server tests passed with zero skips. Repeat the preceding 19-file server run adding data-sources/history-at, sports/event-revisions and schedule/slate-prices. Both fixture URLs pointed to disposable PostgreSQL. The history test uses an isolated schema and rolls back.
- 104 client tests passed. From client run `node --import tsx --test src/features/markets/{ticket-selection,default-selection,market-trade-core,side-price,trade-ticket-core,schedule/*}.test.ts` in Bash or zsh.
- 68 Chromium cases passed under Vite with mocked authentication, API and chain responses. Desktop ran e2e/parity-leagues.spec.ts and e2e/parity-markets.spec.ts (24) and e2e/schedule.spec.ts (22). The 360×740 and 430×932 phone views each ran 11 cases from e2e/mobile/schedule.spec.ts and e2e/mobile/parity-glance.spec.ts. This was a development build. The two extended Close tests verify the held Sell balance clears on changing sides. No orders were sent.
- Client app, browser test and server TypeScript checks passed. The server used the same isolated pinned Privy dependency as DATA-02. Changed TypeScript files passed ESLint. No production migration, deployment or full CI run.

## DATA-04 feature materialization

data-sources/features.ts materializes pregame-moneyline-v1 on demand from migration 0091. It reads event identity only from the current tables and obtains both historical rows inside a read-only repeatable-read transaction. It requires a matching provider, league, event and kickoff. Both observation and availability must precede or equal the requested cutoff. The event must still be scheduled before kickoff. Missing rows, duplicate requests, invalid outcome shares and mismatched content hashes abort the batch.

The returned manifest records the purpose, definitions, event and line revision IDs, source, book, cutoff, observation and availability times, kickoff, prices in basis points, lead and observation age. It hashes the deterministically ordered manifest. No new database tables, raw payloads or retention periods. The v1 line hash is shared with schedule/line-history.ts. Reverting these modules leaves 0091 intact.

data-sources/feature-rights.ts checks registry league scope, storage, the specific training or evaluation purpose and derivative permission before opening a transaction. D-191 remains in force. No real source was approved or used. The PostgreSQL integration test substitutes an isolated synthetic source policy only in the test process. It verified ordering, late arrivals, batch refusal, missing lines, reschedules and corruption. Data from other odds schemas and live model integration remain outside this slice.

## SPORT-03 multi-sport report

benchmark/sport-report.ts consumes a verified evaluation manifest and evidence keyed by internal event ID and cutoff. benchmark/sport-metrics.ts uses the current settlement rule hashes, schedule settlement decisions and NFL tie-void rule. No transaction or execution path consumes the report.

- Group by competition, two-way or three-way moneyline, source, book, opening or current quote, and exact lead time. Score each binary side separately using calibration/scores.ts and calibration/reliability.ts. Model comparisons use the same games for both scores and separate each forecast version. Counts, clipping, Wilson intervals, small-bin flags and missing coverage stay visible. No significance or promotion claim.
- The result cutoff is separate from the feature cutoff. Exclude voids, stale inputs, pending results, disputed rule hashes and unverified soccer extra-time results from scoring. Count fresh postponements as void. Regulation draws pay the draw side. Resolved overtime counts for winner markets. Outcomes here are analytical labels only.
- Keep book reference shares apart from order-book depth. venue-data/executable.ts walks the supplied asks at the requested size, before fees. Report full and partial fills, spread, available size, age and impact. liquidity/capacity.ts discounts unmeasured depth. Reject crossed, invalid, future or stale quotes from liquidity means.
- Enumerate mutually exclusive long YES payouts including specified void refunds. Sum per-game downside bounds by competition, market type and timestamp. Deduplicate repeated reference books. Refuse mixed accounts in a snapshot and unknown sides. Missing holdings are incomplete. A snapshot covers only the supplied games. No inferred covariance, short positions, combos, spreads, totals or recommendations.

The adapter accepts typed, pre-matched evidence. It checks purpose, source permissions, rule hashes, event identities and times but cannot prove authenticity of external observations. Real reporting still requires approved sources, mapped contracts and evidence readers. Current event_line_history supplies schedule lines. NFL tests cover rules without assuming a populated NFL line history. The existing production gates, UI and model-promotion paths are unchanged.

### DATA-04 and SPORT-03 verification

411 tests passed in 59 suites, zero failures or skips. This focused run overlaps earlier runs. All 17 competition fixtures checked winners, draws or ties, overtime, stale observations, postponements and mismatched rules. A two-book NBA fixture verified that two references share one position snapshot and that late observations leave the original dataset unchanged. A mixed NBA and EPL fixture kept the markets separate. The EPL draw priced at 25% scored 0.5625 on the draw side. Extra time without the regulation score stayed pending. These are synthetic checks of arithmetic and control flow.

The server TypeScript check passed using the isolated pinned Privy package described above. ESLint and Prettier passed for changed TypeScript files. No changes to live sources, rights, database schema, signed decisions or production settings. No live benchmark or forecasting experiment ran. No deployment.

Reproduce in Bash or zsh with Node 22.22.3, project dependencies and TEST_DATABASE_URL set to a disposable PostgreSQL instance. Feature tests create session-local temporary tables. The history test creates a schema within a rolled-back transaction. The synthetic approval mock requires the Node test module-mocking flag and stays isolated from the registry refusal test.

```bash
cd server
export NODE_ENV=test DATABASE_URL=postgresql://localhost/test PRIVY_APP_ID=test PRIVY_APP_SECRET=test
export FEATURE_FIXTURE_URL="${TEST_DATABASE_URL:?use a disposable test database}"
export HISTORY_FIXTURE_URL="$FEATURE_FIXTURE_URL" COVERAGE_FIXTURE_URL="$FEATURE_FIXTURE_URL"
node --experimental-test-module-mocks --import tsx --test src/lib/{benchmark/{sport-metrics,harness,market-forecaster},calibration/{core,reliability-002},liquidity/capacity,venue-data/{book,executable},exposure/correlation,data-sources/{registry,training-gate,use-check,features,features-postgres,history-at,event-coverage,coverage-queries},odds/report-coverage,schedule/{slate-prices,workflow-parity,league-lifecycle,chat-schedule,espn-schedule,line-history,market-plan,market-resolution,market-settle,market-switch},sports/{event-revisions,ingest,market-observations},paper/{paper-core,paper-schedule-sides,paper-external},combos/combo-rules,settlement-rules/rulebook}.test.ts
```

## DATA-05 encrypted recovery drill

Local validation on 2026-12-22 with PostgreSQL 16.14 and age 1.4.0. Run `bash .github/scripts/db-recovery-drill.sh` from the repository root. The private cluster, generated data and temporary identity are removed on exit. The script accepts no remote target, credentials or input files.

The first run produced 67,325,501 encrypted bytes. Dump, encryption, size check and local readback took 2,677 ms. Decryption and transactional restore took 799 ms. The dump used a separate read-only role. Source and restored data agreed for 200,000 generated rows, 5,000 notes, schema constraints, sequence state, migration markers and sample event and line history. A modified note changed the fingerprint. Wrong-key and truncated-file controls failed as expected. Both append-only guards and the foreign key rejected invalid operations. Synthetic erasure and source purge replay ran twice and preserved the retained row.

These are local measurements with two databases in one disposable cluster, not a production recovery objective or evidence of independent offsite recovery. Migrations 0081, 0084 and 0091 were exercised against a small fixture schema. The manual synthetic workflow now uses a common R2 region for readback and a stronger fingerprint. It was not dispatched. No production workflow or settings changed. The prior R2 readback failure remains unexplained. See docs/runbooks/database-backup.md for the remaining activation gates.

The shared SQL in `.github/scripts/db-synthetic-fingerprint.sql` hashes both tables in key order and includes constraint definitions and the notes sequence. `server/src/lib/ops/backup-plan.test.ts` checks the local drill and manual workflow safeguards. The local row fingerprint was `111d68418c34911bb833635ed55070f05e52ee81a7fbd4c19dd596c3815e6246`.

## SPORT-04 lifecycle fixtures

`server/src/lib/schedule/league-lifecycle.test.ts` runs seven tests for every entry in LEAGUE_REGISTRY. All 119 passed. Cases cover season phases including offseason, breaks and stale calendars, empty slates, missing odds, freshness boundaries, scheduled and in-progress games, postponements, cancellations, historical suspension and resumption, finals and out-of-order corrections. Current suspensions retain the live freshness limit. NFL and schedule resolution planners withhold submissions on delayed or conflicting results and submit when scores agree.

`client/src/features/markets/schedule/use-schedule.ts` marks retained games delayed on failed reads for the same league and period. `SchedulePage.tsx` uses slate timestamps and hides the live summary during delays. `ScheduleGameRow.tsx` replaces the live indicator with Delayed. The NBA regression in `client/e2e/schedule.spec.ts` advances the clock across a failed poll and recovery. This browser scenario exercises the shared UI. Provider-specific live outages and production permissions remain outside fixture coverage.

The selected server suite passed 579 tests with zero skips, including backup tests and disposable PostgreSQL history, coverage and feature fixtures. Mocked Chromium passed 69 tests across desktop schedule and parity suites and mobile schedule and glance suites at 360 and 430 pixels. No live trades or external feeds were used.

ESLint passed on the changed TypeScript files. Server, client and browser test type checks passed. The local server check used the cached pinned Privy dependency.

## DATA-06 provider comparison

Run `node --import tsx src/scripts/provider-shadow.ts --synthetic` from server. The generated example covers two expected finals and three scheduled polls. Incumbent and candidate completeness were 50% and 100%, reliability 1/3 and 3/3, first-final p95 latency 10 and 30 ms and corrected-event rates 100% and 0%. The one matched event disagreed after correction. Window costs were 200 US cents and unknown. These are invented inputs for testing only.

The NFL preflight for espn-site-api and sportradar-nfl returned blocked before reading a file. Both have storage authorization and unverified evaluation and settlement permissions in rights-registry.ts. The source registry records unverified commercial use for ESPN and permitted commercial use for Sportradar. Neither supplies verified independent provenance here. No real observations were read. Four provider tests passed in the initial run. The command never switches a feed or changes corroboration rules.

From server, use `node --import tsx src/scripts/provider-shadow.ts --example` for the input shape. The file command is `node --import tsx src/scripts/provider-shadow.ts LEAGUE INCUMBENT_ID CANDIDATE_ID FILE`. Exit 2 means blocked by rights. Use one common observation window per file with independently established event IDs, final timestamps and scheduled poll times in milliseconds. Record each poll once, including failures. Include every received final revision with integer home and away scores. Missing polls count against reliability. The first arrival sets latency and subsequent score changes count once per event. Compare latest scores only for paired finals. Include licence, usage, operations and integration costs for the whole window in USD cents. Any unknown component makes the total unknown.

The operator must establish matched event identities, an authorized reference clock and independent outcome sources before interpreting a real comparison. The tool cannot certify upstream independence, recommend a switch or establish settlement rights. The NFL command returned exit 2 with a nonexistent file, confirming that permission checks preceded reads.

## QUANT-01 research reconciliation

Run `node --import tsx src/scripts/reconcile-experiments.ts` from server. The report returned exit 0 with zero problems across 41 entries, 87 distinct artifact paths and five consumed sets. It reads registry metadata only. Tests check committed benchmark directories, individual result documents and experiment artifacts against their owning IDs. The report links the previously unlisted EXP-038 nflseedr-meta.txt alongside the existing artifacts. The Phase 0 audit proposes EXP-035 for soccer. No registered run or result was found for it.

| Primary purpose | Entries | Ungraded | Level 1 | Level 2 | Level 3 | Level 4 | Level 5 |
| --------------- | ------: | -------: | ------: | ------: | ------: | ------: | ------: |
| Predictive      |      23 |        2 |       5 |      11 |       4 |       1 |       0 |
| Execution       |       2 |        2 |       0 |       0 |       0 |       0 |       0 |
| Economic        |       5 |        3 |       2 |       0 |       0 |       0 |       0 |
| Supporting work |      11 |       11 |       0 |       0 |       0 |       0 |       0 |

The primary purpose for each ungraded record is a review judgment in `server/src/lib/experiments/reconcile.ts`. EXP-019 describes scheduled costs and EXP-020 lacks local order books. Neither establishes execution quality. EXP-017, EXP-021 and EXP-022 lack economic observations. EXP-025 stopped without a verdict and EXP-026 remains a draft. Illustrative economics inside a predictive report receive no separate grade. EXP-012 supports the market. EXP-037 remains negative. No grade, prior verdict, holdout designation, promotion criterion or training permission changed.

`server/src/lib/experiments/registry.test.ts` exercises the historical digest, appended entries, artifact coverage by study ID, duplicate and erased consumption, and attempted confirmation after a low-level first read. The digest pins the first 41 parsed entries in order. Future corrections should append a superseding entry. New ungraded entries need a purpose recorded in the review map.

The DATA-06 and QUANT-01 regression run passed 326 tests with zero skips, including provider comparison, registry, lifecycle isolation, benchmark, calibration, backup, schedule and disposable PostgreSQL fixtures. ESLint passed for changed TypeScript and server type checking passed with the cached pinned Privy dependency. No holdout was reopened and no provider call was made.

## QUANT-02 prospective protocol

Run `node --import tsx src/scripts/prospective-preflight.ts` from server. The draft returned exit 2 and fingerprint `9a905cf2545f9d3fa17e4c295b68bf73cca455d1cb9e686e1b22a32e85617a6b`. The initial rights findings are superseded by the [provider review](../../strategy/data-model-ownership/quant-evaluation-rights.md). No EXP id was registered. No real observations were collected or models promoted. D-196 supersedes the research pause in D-193. Existing training suspensions remain in effect.

## QUANT-03 horizon benchmarks

The initial 20 tests in `server/src/lib/benchmark/horizon-report.test.ts` passed on generated data. One test per registry competition checks decision-time pairing and coverage at 24 hours and one hour. Other tests cover preflight, timing, invalid observations, fee availability and reproducible weekly intervals.

The [game-level protocol draft](../../experiments/game-horizon-protocol-draft.md) specifies the proposed family, sample, stopping rule, uncertainty and existing promotion criteria. The benchmark is a pure calculation on prepared inputs. It has no live recorder, confirmation test or authority to use real data. Event and contract mapping, contemporaneous snapshots, independent outcome confirmation and fresh cohort provenance still require an authorized pipeline.

`server/src/lib/benchmark/horizon-report.ts` scores each binary side separately. It reports blend and consensus Brier, log loss, calibration, paired log-loss gain, signed reference CLV and weekly bootstrap intervals. The schedule supplies the denominator. The audit rows distinguish unavailable or invalid inputs from scored observations and record full-depth purchase estimates with known fees. Joint count requires a score, CLV and priced book. A synthetic six-contract ask at 0.50 priced five contracts at 0.52 including fees. Future fees, stale depth and missing fees removed pricing without discarding valid predictive pairs.

The final 22 focused tests include reversed CLV direction, no selection on ties, empty slates and mixed-version rejection. The expanded run passed 371 tests with zero skips, including evidence, cluster bootstrap, CLV, lifecycle, source rights, registry and disposable PostgreSQL regressions. Changed TypeScript passed ESLint. Server type checking passed with the cached pinned Privy dependency. No external observations or holdouts were accessed.

## QUANT-04 specialist comparisons

`server/src/lib/benchmark/specialist-panel.ts` pairs frozen specialist versions with a single consensus snapshot for each event, rule, contract side and horizon. Missing, invalid, timestamp-mismatched or late forecasts exclude that decision from every version's scores. Scheduled events remain in coverage. Duplicate and undeclared versions are refused. The caller supplies the prepared forecasts. No model was trained or run against real outcomes.

`benchmark/horizon-report.ts` reports specialist, 50:50 blend and market calibration, Brier and log loss. Specialist gain is market minus specialist log loss. Blend versus specialist is specialist minus blend log loss. Positive values favor the second forecaster in each subtraction. Paired intervals resample the same kickoff weeks as the existing benchmark. The new comparisons are descriptive and outside the proposed QUANT-02 family.

`benchmark/horizon-report.test.ts` tests two synthetic specialists across four scheduled games. One game had a common observation, one had a mismatched timestamp, one had a late receipt and one lacked a forecast. Both specialists scored the same one game with identical baseline scores. The 30-week fixture checks reproducible intervals for both differences.

From server, `node --import tsx src/scripts/specialist-preflight.ts vault-2006-2009` returned exit 2 with a spent-set refusal. Only holdout registry metadata was read. Sealed, spent and unregistered cohort tests all deny authorization. The preflight has no approval path. Actual comparisons require storage and evaluation permissions, a fresh independently reviewed cohort and a registration freezing the proposed specialist family and multiple-testing plan. The pure benchmark accepts prepared data and cannot itself attest to provenance. No live recorder, model promotion or new confirmatory result was introduced.

## QUANT-05 signal isolation

- **EV boundary.** `server/src/lib/ev/signal.ts` validates the eligibility document and rejects ambiguous approvals. `ev/ev-inputs-read.ts` checks the returned identity, exact version, evidence flag, decision window, cutoff, probability and sample distribution before using a loader result. A refused result falls back to consensus where available. `ev/signal.test.ts` checks malformed documents, version swaps, missing evidence, late and out-of-window forecasts, invalid distributions and an eligible positive control.
- **Audit consistency.** `server/src/scripts/stage2-prod-audit.ts` uses the validated list and the same signal@version identifiers as trade-quality facts. It excludes market consensus and refuses a missing or invalid list. The identity helper is tested locally. No production audit was run.
- **Sizing and portfolio.** `ev/read.test.ts` used disposable PostgreSQL with migrations 0039, 0040, 0042 through 0048 and 0054. A loader that would throw if called remained unused. EV reported market consensus and no approved signal. Sizing with trading settings enabled still returned zero, the slate committed no capital and the trade-quality call passed on the opportunity. Exposure and portfolio-fit regressions also passed.
- **Execution and recovery.** `agent/execution-gate.test.ts` rejects fabricated approval, probability and confirmation arguments for every money tool in user testing and autonomous mode with automatic trading disabled. `lifecycle/isolation.test.ts` checks direct imports of experimental reports in server and client code. Serving and promotion tests cover immediate consensus fallback, approval before restoration, logged rollback and refusal without a predecessor. The strategy engine's global kill switch disarmed before trigger evaluation.

The selected suite passed 341 tests across 85 suites with zero skips. Changed TypeScript passed ESLint and server type checking passed with the cached pinned Privy dependency. Verification covers the current application paths and generated data. Standalone calculation helpers assume prepared inputs. Import checks do not establish runtime provenance for arbitrary external data. No wallet, venue or live policy was changed.

## Quantitative research resumption · 2026-12-23

D-196 authorizes quantitative research on fresh, rights-cleared data only. The D-193 research pause is resolved. D-191 restrictions remain. The initial inventory of 42 sources found zero explicit evaluation authorizations in rights-registry.ts. No observations were requested. Live trading and promotion remain disabled for this work.

| Work     | Implementation and evidence                                                                                                                                                                                                                                                                  | Remaining dependency                                                                                                       |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| QUANT-02 | `server/src/lib/experiments/prospective-plan.ts` reports D-196 separately from collection, live trading and promotion. The prospective preflight exited 2. Of 42 registry sources, zero had explicit evaluation authorization.                                                               | Independent review, verified source permissions, registered candidate, collection window and cohort                        |
| QUANT-03 | `server/src/lib/benchmark/prospective-window.ts` and `horizon-report.ts` require an ordered UTC window. A book one millisecond before the window lost pricing credit while the valid prediction still scored. An early forecast and a result exactly at the exclusive end received no score. | Rights-cleared feed and trusted timestamps for prospective recording                                                       |
| QUANT-04 | `server/src/lib/benchmark/specialist-panel.ts` lists five versioned specialists and their inputs. The draft compares two variants at two horizons per model with Holm correction. The specialist preflight exited 2 for the placeholder cohort.                                              | Verify the rights for each specialist input, freeze the family, register a disjoint fresh cohort and review before scoring |

The initial inventory preceded the public terms review below. Its zero count described general evaluation permissions. The new scoped grant applies only to fresh NFL consensus analysis.

The 27 tests in `server/src/lib/benchmark/horizon-report.test.ts` passed, including retrospective registration, unfinished windows, boundary times, research authorization and the 20 unique specialist comparisons. The broader selected run passed 395 tests across 89 suites with no skips, including model isolation, rollback, kill switches, agent execution and disposable PostgreSQL fixtures. No prospective observations, model verdicts or new holdout uses were produced.

ESLint passed for changed TypeScript. The server type check passed with the cached pinned Privy dependency.

## Evaluation rights review · 2026-12-23

The [provider evidence record](../../strategy/data-model-ownership/quant-evaluation-rights.md) distinguishes public terms, recorded founder decisions and missing contract evidence. One of the three proposed uses is authorized. The subsequent internal retention decision clears that source's policy check only.

| Proposed input             | Evaluation decision                     | Evidence and next dependency                                                                                                                                                                                                                     |
| -------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The Odds API NFL consensus | Authorized for fresh internal analytics | [Restrictions](https://the-odds-api.com/terms-and-conditions.html) permit research, derived values and indefinite storage. No standalone feed resale. Fresh NFL research limits are recorded below.                                              |
| Sportradar NFL results     | Unverified, deny                        | [Master terms §§2.1–2.3](https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions) require written consent for prediction-market use. The signed-in account showed no order form or consent. Obtain the executed documents. |
| Kalshi depth               | Prohibited under standard terms         | [Developer Agreement §§3–3.1](https://assets.kalshi.com/Kalshi-Developer-Agreement.pdf) excludes this independent use. A separate written data licence is needed.                                                                                |

`server/src/lib/data-sources/rights-registry.ts` records scoped evidence and rejects unlicensed Kalshi benchmark storage and evaluation. `server/src/lib/experiments/prospective-plan.ts` reports one scoped evaluation authorization among 42 registered sources. The initial preflight preceded the retention decision below. Both preflights returned exit 2. QUANT-02 and QUANT-04 remain blocked. QUANT-03 remains partial.

`server/src/lib/data-sources/benchmark-rights.test.ts` and `server/src/lib/benchmark/horizon-report.test.ts` check the decisions, exact role and league, retention separation, unsupported uses and disabled actions. The expanded suite passed 427 tests with zero skips, including inference isolation, execution safeguards, rollback and disposable PostgreSQL fixtures. ESLint and server type checking passed using the cached pinned Privy dependency. No feed data was acquired. Live trading and model promotion remain disabled for research. No production configuration was changed.

## NFL retention and contract access · 2026-12-23

[Provider evidence and policy](../../strategy/data-model-ownership/quant-evaluation-rights.md) record the [published storage allowance](https://the-odds-api.com/terms-and-conditions.html), the chosen internal caps and the missing Sportradar contract. The [signed-in Marketplace check](../../strategy/data-model-ownership/quant-evaluation-rights.md#signed-in-marketplace-review--2026-12-23) found one Development application and zero subscriptions across all statuses. D-185 records the owner’s signing attestation. The [public master terms §2.1](https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions) require written prediction-market consent. Keep Sportradar unverified until the applicable agreement and consent are reviewed.

- QUANT-02 remains blocked. The Odds API passed the source readiness check with a 30-day raw limit and 2,282-day minimal consensus limit. The study still requires independent review, fresh registration and an approved window. Both preflights returned exit 2.
- QUANT-03 remains partial. `server/src/lib/data-sources/rights-registry.ts` calculates exclusive expiry from first receipt. `benchmark/prospective-window.ts` excludes expired consensus or closes and preserves denominators. Raw storage disposal is not deployed. Kalshi depth is still prohibited.
- QUANT-04 remains blocked. No suitable Sportradar results permission or specialist input clearance was established. Live trading and promotion remain disabled.

`data-sources/benchmark-rights.test.ts` and `benchmark/horizon-report.test.ts` check scope, invalid dates, earlier deadlines, replay, the exact expiry boundary and independent closing-line coverage. The expanded run passed 429 tests in 89 suites without skips. ESLint and server type checking passed with the cached pinned Privy dependency. No real observations were collected or deleted.

## Signed-in Sportradar verification · 2026-12-23

The owner-provided Marketplace account showed no subscriptions under All, including expired and deactivated entries. No signed terms were available for inspection. This does not disprove D-185 or establish cancellation. See the [account review and evidence needed](../../strategy/data-model-ownership/quant-evaluation-rights.md#signed-in-marketplace-review--2026-12-23). QUANT-02 and QUANT-04 remain blocked on results rights. QUANT-03 remains partial.

`server/src/lib/data-sources/rights-registry.ts` records the account evidence. The new regression in `server/src/lib/data-sources/benchmark-rights.test.ts` checks the distinction between the signing attestation and verified rights. Evaluation, derivatives and retention remain unverified for Sportradar. Only The Odds API passes the scoped source check. The prospective and specialist preflights both exited 2. Collection, live trading and promotion remain disabled for research. The expanded run passed 430 tests in 89 suites with zero skips. ESLint and the server type check passed. No provider observations were acquired or production settings changed.

## Internal Sportradar trial evaluation · 2026-12-23

After the earlier account review, the signed-in Development application showed 17 new trial entitlements. The [rights review](../../strategy/data-model-ownership/quant-evaluation-rights.md#development-trials--2026-12-23) records dates, limits, product classes and the internal-use boundary. The paid NFL agreement question remains open.

- QUANT-02 remains blocked for real-data scoring. `data-sources/rights-registry.ts` records the 17 trial products separately. `experiments/prospective-plan.ts` reports trial scope without authorizing collection, trading or promotion.
- QUANT-03 remains partial. `data-sources/trial-probe.ts` and `scripts/trial-review.ts` limit checks to eight league hierarchies, five competition catalogs and four sports catalogs. Trial IDs cannot supply decisions, closes, results or execution books to `benchmark/horizon-report.ts`.
- QUANT-04 remains blocked. `benchmark/specialist-panel.ts` refuses trial versions. Neither trial participation nor an accessible endpoint grants model evaluation rights.

The signed-in check verified subscription metadata. The local inventory listed 17 products in date. `data-sources/trial-probe.test.ts` used synthetic responses for the 17 request paths, including redaction, refusal, date and rate-limit cases. `benchmark/horizon-report.test.ts` covers rejected trial inputs. The expanded run passed 434 tests in 89 suites without skips. Both research preflights returned exit 2. ESLint and the server type check passed. No production settings changed.

### Authenticated access check · 2026-12-23

`node --import tsx src/scripts/trial-review.ts --check-access` ran once from `server`. All 17 listed products returned `recognized` and the command exited 0. It issued one read per product (17 requests, spaced 1.1 seconds), stored no response and reported no sports data. No model was scored and nothing was compared with market outcomes.

- The credential came from line 81 of the untracked `Mantua-v1/server/.env`, where it is stored as `SPORTRADAR_API_KEY`. No `SPORTRADAR_TRIAL_API_KEY` line exists in that file. The value was passed to the script through the process environment and was never printed or copied. Recognition by all 17 trial products shows it belongs to the Development application. Because it sits in the application's main Sportradar variable, a local server run would spend trial quota on ordinary ingestion, which the trial terms do not cover. Moving it to the dedicated variable is the owner's edit.
- QUANT-02 remains blocked, QUANT-03 partial and QUANT-04 blocked. An authenticated response confirms entitlement only; it grants no evaluation, retention or prediction-market right.

Corrections found while re-running the suite in this workspace:

- `data-sources/hosts.test.ts` ("every outside host in server code is classified") was failing since the provider terms links were added to `rights-registry.ts`. `the-odds-api.com` and `assets.kalshi.com` are now classified as references in `data-sources/hosts.ts`.
- ESLint reported errors in `data-sources/event-coverage.test.ts` (untyped query rows) and `schedule/workflow-parity.test.ts` (string plus number). Both are fixed without changing what the tests assert.
- Full server run: 4,364 tests, 4,340 passed, 4 skipped, 20 failed. All 20 failures are test files that cannot load `@privy-io/node`, which is not installed in this workspace; the type check and ESLint report errors only in `lib/privy.ts` and `middleware/auth-privy-node.test.ts` for the same reason. The PostgreSQL case in `event-coverage.test.ts` is among the skipped tests here (no local database), so its typing fix is checked by the compiler only. Earlier entries in this register that state a clean ESLint or full-suite result describe narrower runs.
- Rerun after installing `@privy-io/node` 0.43.0 (the lockfile version, integrity hash matched) into the ignored `server/node_modules` of this workspace; no manifest or lockfile changed. Full server run: 4,468 tests in 1,101 suites, 4,464 passed, 0 failed, 4 skipped. `tsc -b --noEmit` and `eslint . --max-warnings 0` report nothing. The skipped tests need a test database (`VENUE_TEST_DATABASE_URL`, `CALIBRATION_TEST_DATABASE_URL`) or the Foundry build, none of which exist in this workspace.

### Contract build and database-backed tests · 2026-12-23

Both were set up locally so the skipped tests could run. Nothing here touched production or any shared database.

- **Foundry build.** `forge build` in `contracts/` succeeded, with `contracts/lib` linked to the libraries already checked out in the main working copy (their revisions were not compared with `foundry.lock`). `agent-commerce.test.ts` now checks the compiled `ERC8183` artifact: 3 of 3 pass. The standard `npm test` run is 4,468 tests, 4,465 passed, 0 failed, 3 skipped.
- **Test database.** A throwaway PostgreSQL 16 instance on `127.0.0.1:54329` with all migrations through 0091 applied by `drizzle-kit migrate`. The 27 test files gated on `VENUE_TEST_DATABASE_URL`, `CALIBRATION_TEST_DATABASE_URL`, `ODDS_TEST_DATABASE_URL` and the three `*_FIXTURE_URL` variables ran one file at a time (`--test-concurrency=1 --experimental-test-module-mocks`): 96 tests, 96 passed, including the DATA-02 coverage case, the DATA-03 migration 0091 case and the DATA-04 feature replay case that had only been compiled before.

Two findings about the database-backed tests, both present on main before this branch:

1. **They cannot run against a fully migrated database as written.** Migration 0086 (review F-16, #502) refuses `TRUNCATE` on the ledgers and settlement records. Several test files (at least six) reset their tables with `TRUNCATE` in a `before` hook, so the hook fails and the file hangs until the 240-second watchdog. To get the result above, ten `*_no_truncate` triggers were dropped in the throwaway database only (`event_revisions`, `ledger_events`, `market_rule_snapshots`, `override_authorizations`, `pnl_records`, `portfolio_audit_log`, `resolution_reviews`, `resolutions`, `theses`, `trade_calls`). The two on `live_model_forecasts` and `live_model_outcomes` were kept, because `calibration/live-store.test.ts` asserts them. So these 96 passes do not exercise the F-16 truncate guards. The lasting fix is for the tests to stop using `TRUNCATE` on guarded tables; it is not made here.
2. **They cannot run in parallel.** Under the default `npm test` concurrency with the variables set, files that share tables under different advisory locks collide. They need `--test-concurrency=1`. CI sets a stub `DATABASE_URL` and none of these variables, so CI never runs them.

**Finding 1 fixed, 2026-12-23.** `server/src/lib/test-wipe.ts` adds `testWipe(tables)`. In one statement it switches off the truncate guards on the named tables, empties them and switches the guards back on, so a failure changes nothing and the guards are in force during the test body. Eight files that reset a guarded table now use it: `attribution/read.test.ts`, `ev/read.test.ts`, `exposure/monitor.test.ts`, `ledger/store.test.ts`, `pnl/read.test.ts`, `risk/report.test.ts`, `events/run-db-fake.ts` and `paper-trading/paper-db-fake.ts`. No migration, guard or application code changed, and no assertion changed.

Evidence: the throwaway database was dropped, recreated and migrated through 0091 with nothing removed (12 truncate guards present). The 27 database-backed files, one at a time: 96 tests, 96 passed, 0 skipped. All 12 guards were still enabled afterwards. Standard `npm test`: 4,468 tests, 4,465 passed, 0 failed, 3 skipped. `tsc -b --noEmit` and `eslint . --max-warnings 0` report nothing. The helper needs table ownership, so it belongs only on a disposable test database. Finding 2 (serial runs only, not in CI) is unchanged.

Authenticated API requests remain pending configuration of the dedicated Development credential. The catalog and fixture checks establish no live response or feed-quality result.

## Remaining workstreams · 2026-12-23

Built under D-197 (code, tests and simulation only). Each workstream is new files in its own directory under `server/src/lib/`. No existing source file, migration, frozen path, flag or production setting changed. No network call, provider call, database write or real venue data was used. Nothing below is wired into a route, chat, tool registry or job.

| Directory            | Requirements                 | Tests     |
| -------------------- | ---------------------------- | --------- |
| `market-intel/`      | MKT-02, MKT-03, MKT-04       | 48 passed |
| `portfolio-intel/`   | PORT-01 to PORT-05           | 46 passed |
| `external-exec-sim/` | EXEC-03, EXEC-04, EXEC-05    | 58 passed |
| `agent-infra/`       | AGENT-02, AGENT-05, AGENT-06 | 98 passed |

Verification after all four landed: standard `npm test` 4,718 tests, 4,715 passed, 0 failed, 3 skipped. `tsc -b --noEmit`, `eslint . --max-warnings 0` and Prettier report nothing. `vault/frozen-versions.test.ts` and `data-sources/hosts.test.ts` pass, so the frozen model families and the host classification are unchanged. A scan of the new non-test source found no `fetch`, URL, environment read, wall clock, unseeded randomness, signing or database client.

What each status in the table above rests on, and what it does not:

- **Safety properties held by tests.** The optimizer returns zero stake without an approved signal under the committed eligibility list (D-163). The executor refuses any venue object not created by the simulator. The gated model applies the D-191 inference gate before any provider sees a request, and an alternate provider receives nothing by default. Delegated actions outside policy, above a cap, after revocation, on a stale quote, without confirmation or after the kill switch are refused.
- **Wiring not done.** `compare_venue_prices` needs a loader over stored contracts and books, an entry in `assistant/tools.ts`, and a `TOOL_SOURCES` entry in `inference-gate/provenance.ts`. A portfolio change tool needs a reader that builds events and positions from the ledger, then an entry in `assistant/tools-portfolio.ts`. Provider substitution needs a real adapter and changes to `research-chat.ts`, which is inside the hashed forecast closure and so needs an owner decision and a new model version.
- **Findings in existing code, not changed here.** `costs/fees.ts` ignores a schedule's `rounding: "up"`, so Kalshi fees cannot be computed correctly. `contract-spec/equivalence.ts` does not compare `settlement.noOutcomeHandling`. The Kalshi registry entry lists display as a use while commercial use is not permitted. `TradeSimulation.expiresAt` is set but not checked by `authorizeExecution`. After a confirmed action breaks policy, the gate's refusal code is `SIMULATION_DRIFT`, which names the wrong cause.
- **Still blocked, unchanged by this work.** MKT-01 and MKT-05 (venue recording authorization), EXEC-01 (activation checklist and security review), EXEC-02 (legal clearance), AGENT-01 (provider billing and budget alerts; `agent-infra/budget-alert.ts` is arithmetic only), AGENT-03 and AGENT-04 (data-transfer approval and rights), AGENT-06 (review and approval), plus DATA-05, DATA-06, QUANT-02 and QUANT-04.

Register totals: 4 verified, 20 partial, 0 missing, 12 blocked.

## Update onto main after #577 · 2026-12-23

PR #577 (age gating phases 1 to 3) merged first and took migration number 0090 and decision number D-194. This branch was merged with main and renumbered: its migration is now `0091_history_availability` and its decisions are D-196 (quantitative research) and D-197 (finish the remaining plan tasks). Every mention of 0090, D-194 and D-196 that referred to this branch's own work was updated in this register and in the code, so earlier sections now show the new numbers for runs that happened under the old ones. The migration's SQL is unchanged.

Evidence on the merged code: a fresh throwaway PostgreSQL 16 migrated through 0091 (92 migrations, 13 truncate guards). The 27 database-backed files, one at a time: 96 tests, 96 passed, 0 skipped; all 13 guards enabled afterwards. Standard `npm test`: 4,752 tests, 4,749 passed, 0 failed, 3 skipped. `tsc -b --noEmit` and `eslint . --max-warnings 0` report nothing.

Merging this branch runs migration 0091 against production. It is not labelled for automatic merge and waits for explicit founder authorization. About 13,000 lines in the four new directories have not had a complete line-by-line review; passing CI does not establish production readiness for them.

## Data rights inventory · 2026-12-23

Gate 0 item 0.5. Printed from `data-sources/registry.ts` and
`rights-registry.ts` at `0d1b31bc`. This records what the registries say; it
is not legal advice and grants nothing. "Unverified" is never allowed.

A authorized, U unverified, S suspended, P prohibited.

| Source            | Commercial use  | Store | Train | Display | Redistribute | Settle | Evaluate | Simulate | Model provider |
| ----------------- | --------------- | ----- | ----- | ------- | ------------ | ------ | -------- | -------- | -------------- |
| ESPN site API     | unverified      | A     | S     | A       | U            | U      | U        | U        | S              |
| Sportradar NFL    | permitted       | A     | A     | A       | U            | U      | U        | U        | S              |
| nflverse          | unverified      | A     | A     | U       | U            | U      | U        | U        | S              |
| The Odds API      | permitted       | A     | A     | U       | U            | U      | U        | U        | U              |
| Polymarket (intl) | with conditions | U     | U     | A       | U            | U      | U        | U        | U              |
| Kalshi            | not permitted   | P     | U     | A       | U            | U      | P        | U        | U              |
| NWS               | permitted       | U     | U     | A       | U            | U      | U        | U        | U              |
| X API, Reddit API | unverified      | U     | U     | U       | U            | U      | U        | U        | U              |

The registry holds 42 sources. The other 33 are nine approved historical
datasets (store and train only: six SportsDataverse sets, two openfootball
sets, Retrosheet) and 24 with no authorized use. **No source is authorized for
a model provider.**

### Uses running today without an authorized right

| Source                                           | Use            | Permission | Where                                                           |
| ------------------------------------------------ | -------------- | ---------- | --------------------------------------------------------------- |
| ESPN, Sportradar, nflverse                       | Model provider | Suspended  | Chat tools; research agents (ESPN also the analytics assistant) |
| The Odds API, Polymarket, Kalshi, NWS, X, Reddit | Model provider | Unverified | Chat tools and price comparisons                                |
| ESPN, Sportradar                                 | Settlement     | Unverified | `routes/cron-resolution.ts`                                     |
| Polymarket, Kalshi                               | Simulation     | Unverified | Paper fills (D-182)                                             |
| ESPN, Sportradar, The Odds API, nflverse         | Evaluation     | Unverified | Assistant eval set (quarantined)                                |

These are the registry's own "existing" entries; whether each path ran
recently was not measured.

### Enforcement in production

| Switch               | State                                               | Effect                                                   |
| -------------------- | --------------------------------------------------- | -------------------------------------------------------- |
| `INFERENCE_GATE`     | Not set in Vercel production                        | Gate off: nothing is withheld from the model provider    |
| `DATA_USE_ENFORCE`   | Set; value unreadable (recorded as 1 on 2026-12-16) | Blocks unregistered store and display uses where checked |
| `VENUE_DATA_ENABLED` | Not set in Vercel production                        | No venue recording by the application                    |

### Conflicts that need a ruling (founder and counsel)

1. **Kalshi.** Display reads authorized (D-139, D-164, D-182) while commercial
   use reads not permitted, no licence check is recorded, and the 2026-12-23
   evaluation review reads the Developer Agreement (sections 3 and 3.1) as
   limiting API use to the member's own trading. Prices and history are on the
   live Compare page. Until ruled, new work treats Kalshi as denied.
2. **Model provider use.** D-191 permits only verified data; none is verified
   and the gate is off.
3. **ESPN.** Displayed and stored under D-168 with no contract; the only
   source for sixteen leagues and the primary settlement source.
4. **The Odds API.** Paid terms cover storing and training. Display is not
   recorded, so new comparison rows cannot show it.

## Model usage records (A9) · 2026-12-24

Capability plan section 10, item A9. **Nothing is active.** No route, page, tool, job, setting or live surface uses this code. The assistant, home chat, Sports Agent, support chat and research agents still record no model spend; connecting them is a later, separately authorized step.

- **Surfaces.** The ops assistant, home chat, Sports Agent, support chat, research agents and evaluations. The table refuses any other name.
- **Table.** Migration `0092_model_usage` adds `model_usage`: one row per call that reached a provider, kept indefinitely. UPDATE, DELETE and TRUNCATE are refused. Every text column is a closed list or a short identifier; there is no error text and no JSON column. No column identifies a person, because a row can never be removed: there is no user, account, wallet, session or chat id, and the recorder makes each request id itself, at random. Spend can therefore not be split by user. The number may change if another branch merges 0092 first.
- **Recording.** `createGatedModel` takes an optional `usage` recorder (`agent-infra/usage-recorder.ts`). Answered, refused and failed calls each leave one record, and a failover leaves one per attempt. A request blocked before it was sent leaves none. A failed write is retried under the same call id, then logged without its text and alerted at most once an hour. One request is held for at most two seconds in total for its records, overlapping calls included. Every record not known to be stored leaves one log line without content. The alert is for a write that failed, or that had at least half of the waiting time and did not finish; a write that was only not waited for is logged and raises none, unless it fails later. If only a request's later writes hang, or `maxWaitMs` is 0 and the store hangs, there is no alert until a write really fails, and none if the process stops first. A single write slower than half the allowance can raise the alert and still be stored.
- **Prices.** `docs/ops/model-prices/anthropic.json`, read from the provider's pricing page on 2026-12-24 for the three models the code calls. A call with an unknown model, no price in force, or an incomplete or unusable token count is recorded as unpriced, never as zero. Names are matched exactly: a dated name (`<model>-20261224`) is unpriced until it is listed.
- **Budget.** `checkModelBudget` reads the stored totals for a budget, thresholds and period its caller gives (there is no default) and raises one `/ops/events` alert per threshold crossed. Unpriced calls that may have been billed (an answer that could not be read, or any token count, included) raise their own alert at 1, 10, 100, 1000 and so on. The period is a fixed one between two UTC midnights: with a rolling window every run would be a new period and alert again. Changing the budget amount also repeats its alerts. Nothing calls it yet.
- **Alerts and the pool.** An alert takes its lock only if it is free, so it never waits for another run; the run that did not get it reports nothing raised and a later run asks again. If the run that had the lock fails and nothing asks again, that alert is lost. Its transaction has a server-side statement limit below the pool's client-side one, and a connection that saw an error is closed, so none goes back to the pool with a transaction open. The pool handed in must give each client an `error` handler, as `db/client.ts` does; a script with its own pool would crash without one if a connection dropped during an alert.
- **Totals.** `usageTotal` and `usageByDay` (day, surface, model) in `agent-infra/usage-store.ts`, with unpriced calls counted beside the cost.

Before any surface is connected:

- An alert path outside the database. These alerts are rows in the same database as the records: **while the database is down no alert can be raised**, and the server log is the only sign that records are being lost. The same holds while the server's clock throws or gives no time, because the alert is dated by it.
- The model names in real responses checked against the price list, dated names included.

Limits:

- Cost is list price on the tokens the provider reported, not the invoice. A refusal before any output is not billed in some categories, so its cost here can be too high. Batch and fast-mode prices, the US-only inference multiplier, search fees and discounts are not modelled.
- The gated model returns whole answers. A streamed call, and one that fails part-way through a stream, are not proven; a failed call has counts only if the adapter puts them on its `ProviderError`.
- A model name is stored if it looks like one (a letter, then letters, digits and `._:/-`, up to 64). Any other single word that fits, such as a username or an address that starts with a letter, would be stored too; the same holds for a provider id (up to 40, without `:` and `/`).
- The log line of a lost record holds an error's class name, status and code if they look like identifiers (up to 40 letters, digits and `_`). An error whose name or code is one such word puts that word in the log.
- Times are set by the writer: `called_at` is the server's clock at the start of the call, and a wrong clock files a call under the wrong period and price. Any finite time is accepted, however absurd.
- A slow write can be logged as lost and still land.
- Retries inside a provider's SDK are not seen: they count as one call, with the tokens of the last.
- As with migrations 0086 and 0091, the table owner can still remove the guards deliberately, and CI runs no database test.

Local evidence on a fresh temporary PostgreSQL 16, deleted afterwards: 93 migrations applied from zero; the 32 database-backed test files, one at a time, 155 of 155 passed; 15 of 15 truncate guards enabled before and after; the recovery drill exited 0. The drill does not include this table. With the TRUNCATE guard dropped, the alert lock made to wait, or a failed connection put back in the pool, the matching tests fail.

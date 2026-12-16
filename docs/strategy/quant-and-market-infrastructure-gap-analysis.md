# Quantitative intelligence and market infrastructure: gap analysis and task proposal

Written 2026-12-16 against `main` at `fe9a928` (#476). It answers the owner's
"Quantitative Intelligence, Research and Market Infrastructure Strategy",
section 14 step 1 (map each requirement to implemented, partial, missing or
blocked) and step 3 (propose incremental tasks), and section 15.10's audit
phase.

This document is an inventory and a plan. Nothing in the product, the
database, the contracts or any switch was changed to write it. No model was
retrained or promoted. D-134, D-163, D-178 (kill switch), D-179, D-180 and the
spent 2006 to 2009 vault are untouched, and every task below preserves them.

Paths: `lib/` = `server/src/lib/`, `mig` = `server/drizzle/migrations/`.

## 1. Summary

The quantitative half is further along than the strategy says. Power
analysis, Monte Carlo risk, a holdout access log, BH-FDR, a fixed pregame
closing line and fail-closed D-163 tests all exist. What is missing is mostly
_connective tissue_: one experiment registry, one evidence ladder, clustered
uncertainty, and league as a dimension outside the forecasting reports.

The infrastructure half has a real on-chain core (factory, market, resolver,
nine-criteria resolution gate, dispute window, idempotent on-chain state). It
also has four structural risks the strategy is right to target:

1. **Single-source settlement.** The second outcome provider is `null`
   "until DM-107's vendor is chosen" (`server/src/routes/cron-resolution.ts:107`).
   ESPN settles every schedule league, and its commercial terms are recorded
   as `unverified` (`lib/data-sources/registry.ts`).
2. **One hot key does everything.** `MARKET_SIGNER_PRIVATE_KEY`
   (`server/src/env.ts:389`) is the resolver signer, operator, keeper and
   seeder. Resolution is a plain `msg.sender` call, not a signed attestation.
3. **The manual override is guarded only by `CRON_SECRET`**
   (`server/src/routes/resolution-ops.ts:244`), the secret that cron-job.org
   and GitHub Actions also hold.
4. **Market rules have no version or hash.** Settlement rules are TypeScript
   (`lib/schedule/market-settle.ts`), so a code change silently changes the
   terms of open markets.

Recommended order: fix the three settlement-security items first (small,
high consequence), then the P0 research governance pieces, then the registry
and lifecycle work. Section 4 lists the tasks.

## 2. Quantitative intelligence (spec sections 2 to 10)

| Spec § | Requirement                                 | Status            | What exists                                                                                                                                                                                                                                                | Gap                                                                                                                                                                                                                                 |
| ------ | ------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2      | Evidence classification (5 levels)          | Partial           | Verdicts in `lib/evidence/verdict.ts`; eligibility (approved / interim / not approved) in `lib/gate/eligibility.ts`; lifecycle log `model_lifecycle_events` (mig 0041); run artifacts with config, seed and data version (`lib/benchmark/run-artifact.ts`) | No level enum, no evidence type (predictive / execution / economic), no experiment ID anywhere (0 hits)                                                                                                                             |
| 3      | Power and sample size                       | Partial           | `requiredN` and `minDetectable` (`lib/evidence/power.ts:52`), power study, paired log-loss tests (`lib/evidence/combination.ts`, Diebold–Mariano in `lib/benchmark/significance.ts`), targets 1385 / 849 / 300 (`lib/evidence/prospective.ts`)             | Assumes independent games. No event- or week-clustered variance; `lib/calibration/bootstrap.ts` resamples games independently. Gate 011 review finding 5 already flagged this                                                       |
| 4      | Closing line value                          | Partial           | Fixed pregame closing line, strict cutoff (`lib/forecast/closing-line.ts`); signed CLV split executable vs reference with skip counts (`lib/forecast/clv.ts`, `/api/calibration`); observations open/t24/t1 (mig 0034); venue books (mig 0042)             | Not reported per league, horizon or probability range; no clustered CIs; forecast rows keep a reference price but no bid, ask, depth or fee at forecast time                                                                        |
| 5      | Monte Carlo portfolio risk                  | Implemented (NFL) | Gaussian-copula slate risk with 20,000 paths (`lib/scenarios/slate-risk.ts`); season-forward equity and drawdown, seeded (`lib/risk/forward.ts`); block bootstrap for correlation (`lib/exposure/correlation.ts`)                                          | Correlations come only from NFL season-week pairs; no other league; no capital locked in unresolved markets                                                                                                                         |
| 6      | Capital efficiency                          | Partial           | `daysToSettlementDeadline`, `evPerDollarPerDay` (`lib/ev/evaluate-extras.ts`); time-weighted return (`lib/pnl/returns.ts`)                                                                                                                                 | No annualized equivalent (0 hits), no portfolio lock-up, no opportunity cost                                                                                                                                                        |
| 7      | Multiple testing and governance             | Partial           | BH-FDR (`lib/evidence/fdr.ts`, `lib/gate/bh-check.ts`); pre-registrations (evaluation plan 007, gate 011, price-gap, venue-gap); prereg timing check (`lib/gate/prereg.ts`); vault access log (`lib/vault/access.ts`, `docs/vault/access-log.jsonl`)       | No Holm (0 hits), no Deflated Sharpe, no single experiment registry (`docs/benchmarks/README.md` omits ev-014, costs-016, liquidity-017, sizing-018, scenarios-019, power and venue-gap runs), no holdout registry beyond the vault |
| 8      | Market-anchored Bayesian research           | Partial           | Log-odds blend toward the market with a held-out grid (`lib/forecast/calibration-blend.ts`); log-odds stacking (`lib/synthesis/methods.ts`); encompassing test; as-of joins (`lib/odds/as-of.ts`)                                                          | No explicit prior + empirical likelihood-ratio module. Every beyond-market feature tested so far lost to the market (D-157, D-159), so this is research only                                                                        |
| 9      | Trader and agent analytics                  | Partial           | ROI, win rate, profit factor, drawdown (`lib/agent/ledger-metrics.ts`); attribution and skill vs luck (`lib/attribution/*`); effective number of bets (`lib/exposure/concentration.ts`); agent research evaluation (`lib/research/eval.ts`)                | No skewness, no win-rate-versus-payoff diagnostic, no effective sample size for returns                                                                                                                                             |
| 10     | Quote semantics                             | Partial           | Proportional and additive de-vig, N-way (`lib/odds/convert.ts`); soccer three-way needs all three prices (`lib/schedule/line.ts`); book walking (`lib/venue-data/executable.ts`); Polymarket mirrored side flagged `own:false`                             | No Shin or power de-vig; the Kalshi NO ask is always derived; no arbitrage analysis beyond the venue-gap recorder                                                                                                                   |
| 14.5   | Unapproved signals cannot become actionable | Implemented       | `lib/ev/signal.ts` fails closed with tests across EV, sizing, trade quality; `lib/gate2/signals-check.ts` in `stage2-audit.yml`                                                                                                                            | No test asserts the Mantua score (D-181, `lib/lifecycle/score-model.ts`) cannot reach EV or sizing. Nothing in `lib/ev`, `lib/sizing` or `lib/trade-quality` imports it today, so it is a missing guard, not a leak                 |
| 13     | Per-league application                      | Mostly NFL        | Forecast slices by league; schedule shadow Elo for every league (`lib/forecast/schedule-elo/*`)                                                                                                                                                            | EV, costs, sizing, exposure, risk, attribution, power and CLV have no league dimension. The odds history is NFL only (`lib/odds/the-odds-api.ts`)                                                                                   |

**Blocked by policy, not by code.** Anything that would make a probability
actionable stays blocked by D-163 (no approved signal). Section 8 research
can run in shadow only. The price-gap test (D-180) is not revived.

**Documentation gap.** The 2026-12-16 per-league adversarial audit is cited
in the #476 commit message but is not in `docs/` on main. Spec section 14
step 2 requires it before relying on shadow outputs, so it should be
committed (or its location recorded) first.

## 3. Market infrastructure (spec section 15)

| Spec § | Requirement                   | Status                   | What exists                                                                                                                                                                                                                                                                                                      | Gap                                                                                                                                                                                                                                                                        |
| ------ | ----------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 15.2   | Market Registry               | Partial                  | `markets` + `market_outcomes` (`server/src/db/schema/markets.ts`); deterministic market id (`lib/market-id.ts`); provider ids on events (mig 0027); per-sport endings in `lib/schedule/market-settle.ts`; contract spec versioning with raw hash and review status (`lib/contract-spec/versioning.ts`, mig 0043) | No rule version or hash per market, no approved-source list, no quorum policy, no history. `lib/schedule/market-rules.ts` says no schedule league has a market (contradicts D-183) and proposes a 7-day postponement rule that the code does not follow (it voids at once) |
| 15.3   | Lifecycle and workflow engine | Partial                  | On-chain OPEN → FROZEN → RESOLVED/INVALID → SETTLED (`contracts/src/markets/Market.sol`); off-chain confidence states with a transition table and append-only history (`lib/sports/resolution-confidence.ts`, mig 0014); `mantua_audit_log`                                                                      | No discovered/validated/scheduled/suspended/postponed states. No durable queue, dead-letter or sweep lock (Vercel daily cron and `resolution-backfill.yml` can overlap). No DB-vs-chain reconciliation job. Settlement runs once a day (`vercel.json`, `0 11 * * *`)       |
| 15.4   | Market Generation Agent       | Partial (templates only) | `lib/schedule/market-plan.ts` templates (line required, under 36 h old, 3-day horizon), league switch `SCHEDULE_MARKET_LEAGUES`                                                                                                                                                                                  | No per-market approval; no agent drafting (which is fine at this stage)                                                                                                                                                                                                    |
| 15.5   | Sports Data Streams           | Partial                  | Provider interface (`lib/sports/provider.ts`), append-only venue and market observations (mig 0034, 0036, 0042), schedule changes (mig 0064), stat revisions with content hash and available-at (mig 0078), feed freshness breaker                                                                               | `events` scores and status are overwritten in place, with no first-observed time or revision. No event bus, no versioned payload schemas beyond `resolution-evidence@1`, no retention policy                                                                               |
| 15.6   | Outcome Verification Service  | Partial, single source   | Nine-criteria gate minting a `ResolutionAuthorization` (`lib/sports/resolution-criteria.ts`); conflicts go to disputed then manual review; dispute window and operator hold (D-104)                                                                                                                              | Secondary provider `null`; for schedule leagues the "two reads" are the same ESPN feed. No evidence hashes, no signed attestations, no post-settlement correction monitoring                                                                                               |
| 15.7   | Settlement Engine             | Partial                  | `Resolver.sol` with signer and operator roles, rotation, two-step transfer, tests; duplicate resolution blocked on-chain (resolve needs FROZEN); hook pause                                                                                                                                                      | Resolution is not a signed message (no chain id / contract / rule hash / nonce binding). One raw EOA key, no KMS or multisig (security review findings I-01/I-02). Override behind `CRON_SECRET`. `Market.split/merge` cannot be paused                                    |
| 15.8   | Technology                    | Missing                  | Postgres via Drizzle; Vercel cron, cron-job.org, GitHub workflows                                                                                                                                                                                                                                                | No job queue, no OpenTelemetry, no object storage for evidence                                                                                                                                                                                                             |
| 15.9   | Data rights inventory         | Partial                  | `lib/data-sources/registry.ts` with `assertUse`; `docs/strategy/data-sovereignty-gap-analysis.md`                                                                                                                                                                                                                | `assertUse` is called only by the history ingest, not by settlement or schedule ingest. ESPN `unverified`, Sportradar contract unsigned. No retention or redistribution policy                                                                                             |

No language model is on the settlement path today (checked the resolution,
market and combo code). Tasks below keep it that way.

## 4. Proposed tasks

Each task is one PR, reuses the components named, and changes no production
switch. Owner-gated items say so.

### Track A: settlement safety (do first)

| ID  | Task                                                                                                                                                                                                 | Reuses                                                                                | Owner gate                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------- |
| A1  | Move the manual resolution override off `CRON_SECRET` to its own secret (or the existing operator auth), with tests that the cron secret is refused                                                  | `routes/resolution-ops.ts`, `lib/audit.ts`                                            | Owner sets the new secret in Vercel                 |
| A2  | Advisory lock on the resolution sweep so the daily cron and the backfill workflow cannot run together; reconciliation report comparing DB market state with on-chain state (read-only, workflow)     | `lib/sports/resolution-execute.ts`, `markets-onchain.ts`                              | None                                                |
| A3  | Market rule snapshot: freeze the rule set (settle module version, endings policy, sources) into a hashed, append-only row when a market is created; settlement refuses if the hash no longer matches | `lib/contract-spec/versioning.ts` pattern (mig 0043), `lib/schedule/market-settle.ts` | None; migration 0079 or next free                   |
| A4  | Fix the stale `market-rules.ts` / `market-plan.ts` / `market-settle.ts` headers and record the actual postponement rule (void at once) as a decision, or ask the owner to choose the 7-day rule      | —                                                                                     | Owner picks the postponement rule                   |
| A5  | Key separation plan (signer vs operator vs keeper, KMS or multisig) as a written threat model only                                                                                                   | `docs/security/markets-contracts-review.md`                                           | Owner; any contract change needs independent review |
| A6  | Second outcome source for at least the NFL, wired into the existing `SecondaryProvider` slot so the `corroborated` criterion stops being an exemption                                                | `lib/sports/consensus.ts`, DM-107                                                     | Owner chooses and licenses the vendor               |

### Track B: research governance (P0 in the spec)

| ID  | Task                                                                                                                                                                                                                                                                                                                                     | Reuses                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| B1  | Experiment registry: one append-only table (or JSONL like the vault log) with experiment ID, hypothesis, family, pre-registration link, data version, seed, sample size, result, failed or stopped status. Backfill every run in `docs/benchmarks/` plus the omitted ones (ev-014 to scenarios-019, power, venue-gap, price-gap stopped) | `lib/vault/access.ts`, `lib/benchmark/run-artifact.ts`  |
| B2  | Evidence ladder: a level 1 to 5 enum and evidence type on registry entries, computed from existing verdicts and eligibility, display only; a test that no level authorizes promotion                                                                                                                                                     | `lib/evidence/verdict.ts`, `lib/gate/eligibility.ts`    |
| B3  | Holm next to BH in `lib/evidence/family.ts`, with confirmatory vs exploratory family labels on B1 entries                                                                                                                                                                                                                                | `lib/evidence/fdr.ts`                                   |
| B4  | Event- and week-clustered bootstrap and clustered variance in `requiredN`; re-run the power study and record whether the 849/1385/300 targets move (they would only grow; no rule changes without the owner)                                                                                                                             | `lib/calibration/bootstrap.ts`, `lib/evidence/power.ts` |
| B5  | Regression test that the Mantua score (D-181) cannot reach EV, sizing or trade quality                                                                                                                                                                                                                                                   | `lib/gate2/signals-check.ts`                            |
| B6  | Holdout registry generalizing the vault log to every held-out set in use                                                                                                                                                                                                                                                                 | `lib/vault/access.ts`                                   |

### Track C: market intelligence and analytics (P0/P1)

| ID  | Task                                                                                                                                    | Reuses                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| C1  | CLV report by league, horizon, probability range and model, with clustered CIs and missing-quote counts                                 | `lib/forecast/clv.ts`, `lib/forecast/slices.ts`, B4                 |
| C2  | Record bid, ask, depth and fee at forecast time where a venue book exists                                                               | mig 0042 books, `lib/venue-data/executable.ts`                      |
| C3  | Shin and power de-vig alongside proportional/additive, recorded as method on each observation, no change to the consensus in production | `lib/odds/convert.ts`                                               |
| C4  | Annualized equivalent, portfolio capital lock-up, and win-rate-vs-payoff and skewness diagnostics, labelled supplementary               | `lib/ev/evaluate-extras.ts`, `lib/agent/ledger-metrics.ts`          |
| C5  | League dimension for exposure, risk and attribution reports (correlations per league or shrunk to zero where no data)                   | `lib/exposure/correlation.ts`, `lib/scenarios/slate-risk.ts`        |
| C6  | Market-anchored likelihood-ratio research harness, shadow only, chronological validation, registered in B1                              | `lib/forecast/calibration-blend.ts`, `lib/evidence/encompassing.ts` |

### Track D: infrastructure (after A, sequenced with the owner)

| ID  | Task                                                                                                                                            | Reuses                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| D1  | Append-only event revisions (score, status, first observed, source time) so finals are point-in-time outside `resolutions.source_payload`       | mig 0078 revision pattern             |
| D2  | Extended lifecycle states (scheduled, postponed, suspended, cancelled) as an off-chain table over the on-chain machine, with a transition table | `lib/sports/resolution-confidence.ts` |
| D3  | Evidence hashes on every resolution bundle, then shadow signed attestations (Stage 1, centralized, called that)                                 | `lib/sports/resolution-criteria.ts`   |
| D4  | `assertUse` on settlement and schedule ingest                                                                                                   | `lib/data-sources/registry.ts`        |
| D5  | Postgres-backed job table with idempotency keys and dead-letter, only if A2 shows overlap or retries matter                                     | `agent_intents` backoff (mig 0005)    |

Deferred: Market Generation Agent (15.4), decentralized verification, event
bus, OpenTelemetry, object storage, external APIs. None is justified by a
measured requirement yet.

## 5. Spec checks

The spec's arithmetic was recomputed: the power table (20,323 / 5,081 /
2,259 / 813 / 204 at α 1%, power 80%, σ 0.45), the annualized equivalents
(43.3% at 30 days, 3.7% at 300), the family-wise error (40.1% for 10 tests,
99.4% for 100) and the 95% win-rate example (zero gross profit) are all
correct.

Two notes on the spec itself: section 11's last table row is detached from
its table by a blank line, and section 15.6's "two-of-three quorum" cannot be
applied until A6 provides a second source.

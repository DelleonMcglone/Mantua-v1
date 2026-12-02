# Forecast pairing investigation — can the 120-game shadow evaluation be statistically valid?

**Date:** 2026-11-04 (UTC)
**Scope:** read-only, against `main` @ `1778580`. No code, config or data changed. Follow-up to `2026-11-04-p0-readiness-assessment.md` findings P0.2-9, P0.2-10, P0.3-15.
**Question asked:** does the way legacy and shadow forecasts are collected prevent a statistically valid 120-game evaluation, and what is the smallest correction?

---

## 1. Answer

**Three separate problems, in order of how much they matter:**

1. **The gate's own criteria cannot both be met at 120 games.** Criterion 2 asks for a Brier improvement of at least 0.005; criterion 3 asks for the 95% bootstrap interval of the paired difference to exclude zero. From the four documented replays the per-game standard deviation of the paired Brier difference is about 0.093, so at n = 120 the interval excludes zero only when the observed improvement is at least **0.0166**. If Elo is truly better by the historical 0.012–0.014, the chance of passing criterion 3 at 120 games is about **35%**; if it is better by exactly the 0.005 threshold, about **9%**. This holds no matter how well the pairing is done. (§5)
2. **Pairing is not time-aligned, and the misalignment is one-directional.** Shadow Elo's inputs (seed + finals) do not change between a game week's finals; the legacy estimator's inputs (injury reports, starter, records) change through the week. A legacy view taken on Tuesday is compared with a shadow row written Sunday morning, so the legacy side is systematically the one missing information. Whether this is material cannot be decided from code; it needs the timestamp distribution of the rows already on the ledger (§4, query A). (§3, §4)
3. **Legacy coverage is activity-dependent, but less fragile than the first report said.** The agent's and the analyst's `mantua_probability_gaps` scan writes a legacy row for **every** scheduled game inside its window (36 h, or the week), so one scan by anyone covers a slate. Coverage still depends on someone running a scan each game week, and on _when_ they run it. (§2)

**Smallest correction, in two steps (§6):**

- **Step 0 (read-only, do now):** make `/api/calibration.shadow` report the time gap between each pair, and add a "windowed" pairing that only counts a legacy view taken inside a declared window around the shadow checkpoint. Nothing is written; the owner sees from the first game week whether existing legacy rows are usable.
- **Step 1 (one scheduled write, approve after Step 0's first read):** at the same tick that writes a shadow row for a game, run the legacy estimator once for the home side and write it under a new ledger source (`checkpoint`), paired by (game, checkpoint). Keep that source **out** of the edge qualifier's calibration count and the autonomy-readiness report so a research change does not move a trading gate.

**And one thing to decide while the sample is still empty:** the promotion criteria are pre-registered and "not revisited after looking at the sample". Today the sample has zero paired games, so restating criterion 3 (or the 120) is still pre-registration if it is done now and versioned. §5 gives the arithmetic to choose from.

---

## 2. How legacy forecast rows come to exist

Every legacy row is a projection of one `analyzeMarket` call (`lib/sports/agent-sports-tools.ts:1986`) through a `ForecastSink` (`lib/forecast/forecast-sink.ts:68-91`). The callers, and when they fire:

| Source     | Caller                                                                                        | Trigger                                                                      | Games covered per call                                                                              | Coalescing                          |
| ---------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `page`     | `routes/market-analysis.ts:37-55`                                                             | someone opens a market page (public GET, 60 s cache)                         | 1 side of 1 game                                                                                    | 1 row / side / model version / hour |
| `analyst`  | `lib/analyst-sports-tools.ts:38-41`                                                           | logged-out analyst runs `mantua_analyze_market` or `mantua_probability_gaps` | 1 game, or **every scheduled game in the window**                                                   | 1 / hour                            |
| `scan`     | `lib/agent-chat.ts:1534-1541` → `scanProbabilityGaps` (`probability-gaps.ts:71-115`)          | wallet agent runs a scan                                                     | **every scheduled game** from now−4 h to now+36 h (falls back to the whole week midweek), home side | 1 / hour (per sink)                 |
| `research` | `lib/agent-chat.ts:1792-1796`                                                                 | agent `mantua_analyze_market`                                                | 1                                                                                                   | —                                   |
| `proposal` | `lib/agent-chat.ts:1327-1332, 1382-1390, 1473-1478`; `circle/finalize-agent-trade.ts:128-135` | a trade preview, basket, or fill                                             | 1 per leg                                                                                           | —                                   |

No `cron-*.ts` route imports a sink (`grep -rn forecast-sink server/src/routes` → none). The social-posting cron composes posts through `market-summary.ts:summaryRowFor`, whose `sink` parameter is optional and is not passed from the cron, so it writes nothing either.

**What this means for coverage.** A scan on Saturday or Sunday morning covers the whole Sunday slate; a scan on Tuesday covers Thursday night only (36 h) or, if nothing is inside 36 h, the whole week. The Nov 1 slate's 12 records over 11 games (Task 081 §10) is consistent with one scan plus one extra view. Coverage is therefore "at least one scan per game week by anyone", not "a view per game" as the first report put it. It is still not under the pipeline's control.

## 3. Information conditions: what each model knows at its row's timestamp

| Input                                            | Legacy (`analyzeSide`, `sports-intelligence.ts:267+`)                                                  | Shadow Elo (`shadow-elo.ts:171-205`)       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| Finals / records / form / margin                 | finals on file at call time (`sideFacts`, `agent-sports-tools.ts:1917-1935`)                           | finals with `starts_at < now` at tick time |
| Injuries, report dates, games since, starting QB | open injuries at call time (`listOpenInjuriesForTeam`, `starterQuarterbackId`) — **changes Wed → Sun** | not an input                               |
| Head-to-head                                     | last 6 regular-season meetings at call time                                                            | not an input                               |
| Live score                                       | only when in progress (excluded from scoring anyway)                                                   | not an input                               |
| Book line (`referenceBookBps`)                   | `events.homeWinProbabilityBps` at call time                                                            | feed line at tick time                     |
| Pool price / liquidity                           | at call time (not an input to the probability; stored as reference)                                    | not stored                                 |

Between the last final before a game week and that game's kickoff, the **shadow number for a game does not change** except after Thursday/Saturday games move a rating. The **legacy number can change** every time an injury row or a records refresh lands. So "latest legacy view" vs "latest shadow checkpoint" is not a comparison under equal information unless the legacy view is near the checkpoint. The direction of any bias is against legacy (stale injuries), never against shadow.

Two more properties of the current pairing (`shadow-report.ts:96-131`, `home-gap.ts:58-77`):

- Shadow uses its **latest** row (t1 when present, else t24); legacy uses its latest pregame view **from any source**. Neither side is matched on checkpoint; `checkpoint` is carried on the pair only for reporting.
- The book reference used for favourite bands and subgroups is the **shadow row's** `referenceBookBps` (feed line at the shadow tick), which is fine for banding but is not the line the legacy view saw.
- The tests (`shadow-report.test.ts:97-175`) cover "latest settled checkpoint pairs with the legacy home view" and the criteria statuses; nothing tests time alignment, because the code has no notion of it.

## 4. Can the existing legacy rows be used fairly? — a decision rule, not a guess

Fairness here means: for each paired game, the legacy view was formed with no less information than the shadow row. Operationally:

- a legacy view inside **[checkpoint − W, kickoff)** is acceptable, where W is the window within which injury/records inputs are unlikely to have changed materially. For the t1 checkpoint W = 2 h (final injury designations are out by Friday; game-day inactives are published ~90 min before kickoff and are not ingested). For t24, W = 6 h. These are proposals; the owner sets them before reading the data.
- a legacy view earlier than that is **not** an equal-information pair and should be excluded from the gate's count (it can still be reported as a secondary, "best available" comparison, which is what the current report computes).

Whether enough existing rows satisfy this is an empirical question answerable with SELECT access. Queries (read-only):

```sql
-- A. For every game with both a shadow row and a legacy pregame view: time gap between the
--    latest legacy view and each shadow checkpoint, and the legacy source that produced it.
with shadow as (
  select provider_event_id, inputs_snapshot->>'checkpoint' as checkpoint, created_at as shadow_at, event_starts_at
  from forecasts where source = 'shadow_elo' and after_kickoff = false),
legacy as (
  select distinct on (provider_event_id) provider_event_id, created_at as legacy_at, source
  from forecasts where source <> 'shadow_elo' and after_kickoff = false
  order by provider_event_id, created_at desc)
select s.checkpoint,
       count(*) as pairs,
       percentile_cont(0.5) within group (order by extract(epoch from (s.shadow_at - l.legacy_at))/3600) as median_gap_h,
       count(*) filter (where s.shadow_at - l.legacy_at <= interval '2 hours' and s.checkpoint = 't1')  as t1_within_2h,
       count(*) filter (where s.shadow_at - l.legacy_at <= interval '6 hours' and s.checkpoint = 't24') as t24_within_6h,
       count(*) filter (where l.legacy_at > s.shadow_at) as legacy_after_shadow
from shadow s join legacy l using (provider_event_id)
group by 1;

-- B. Legacy coverage per game week: games with any pregame legacy row, by source
select date_trunc('week', event_starts_at) as week,
       count(distinct provider_event_id) as games_with_legacy,
       count(distinct provider_event_id) filter (where source in ('scan','analyst')) as via_scan,
       count(distinct provider_event_id) filter (where source = 'page') as via_page
from forecasts where source <> 'shadow_elo' and after_kickoff = false
group by 1 order by 1;

-- C. How many scheduled NFL games had NO pregame legacy row at all
select date_trunc('week', e.starts_at) as week, count(*) as games,
       count(*) filter (where f.provider_event_id is null) as no_legacy_view
from events e
left join (select distinct provider_event_id from forecasts where source <> 'shadow_elo' and after_kickoff = false) f
  on f.provider_event_id = e.provider_event_id
where e.home_team_key like 'nfl:%' and e.starts_at >= '2026-10-29'
group by 1 order by 1;
```

Decision rule proposed for the owner: if query A shows that fewer than ~80% of shadow t1 rows have a legacy view inside 2 h (or t24 inside 6 h), the existing rows cannot carry the gate, and Step 1 is needed. If most do, Step 0's windowed pairing is sufficient and no scheduled writer is required.

Until the first game week after the merge has passed, query A returns nothing (no shadow rows yet). The first read is possible after Thursday 2026-11-05 ~01:15 UTC (TNF kickoff).

## 5. Statistical validity of the 120-game gate

### 5.1 The per-game variance, from the repo's own replays

The paired Brier difference's bootstrap intervals in Tasks 085/086 let the per-game standard deviation be back-solved (half-width = 1.96 · SD / √n):

| Replay                 | n   | 95% interval of Δ (Elo − legacy) | SD per game |
| ---------------------- | --- | -------------------------------- | ----------- |
| 2026 wk 1–8 (Task 085) | 119 | [−0.0289, +0.0047]               | 0.0935      |
| 2026 wk 1–8 (Task 086) | 120 | [−0.0289, +0.0062]               | 0.0981      |
| 2025 (Task 086)        | 271 | [−0.0122, +0.0098]               | 0.0924      |
| 2024 (Task 086)        | 272 | [−0.0226, −0.0020]               | 0.0867      |
| **mean**               |     |                                  | **0.0927**  |

(Script: `scratchpad/power.py`; sources `docs/tasks/085-team-strength-foundation.md:87-95`, `docs/tasks/086-team-strength-validation.md:66-72`.)

### 5.2 What 120 games can and cannot establish

| n    | SE of Δ | "CI excludes zero" requires observed Δ ≥ |
| ---- | ------- | ---------------------------------------- |
| 120  | 0.0085  | **0.0166**                               |
| 150  | 0.0076  | 0.0148                                   |
| 200  | 0.0066  | 0.0128                                   |
| 272  | 0.0056  | 0.0110                                   |
| 500  | 0.0041  | 0.0081                                   |
| 1000 | 0.0029  | 0.0057                                   |
| 1319 | 0.0026  | 0.0050                                   |

| True improvement                     | P(criterion 3 passes at n = 120) | n for a point estimate exactly Δ to clear zero | n for 80% power |
| ------------------------------------ | -------------------------------- | ---------------------------------------------- | --------------- |
| 0.005 (criterion 2's threshold)      | **0.09**                         | 1,319                                          | 2,696           |
| 0.010                                | 0.21                             | 330                                            | 674             |
| 0.0137 (2026 holdout point estimate) | **0.37**                         | 176                                            | 359             |
| 0.020                                | 0.65                             | 82                                             | 168             |

Reading: criterion 2 (≥ 0.005) is a low bar that 120 games can clear by noise alone about a third of the time when the true effect is zero (SE 0.0085 → P(Δ̂ ≥ 0.005 | Δ = 0) ≈ 0.28); criterion 3 is a high bar that 120 games clear only for an effect three times larger than criterion 2 demands. Together they make the gate pass mostly on luck at n = 120. This is a property of the sample size, independent of pairing quality; a perfectly aligned pairing has the same SE.

### 5.3 How many games are actually left

Task 081 §3: 2026 regular season = 272 games, 121 played through week 8; week 9 (Nov 1–2) ≈ 14 more. Remaining regular season ≈ **137 games**, playoffs 13. Reaching 120 **paired** games before the Super Bowl needs ~88% of the remaining regular-season games to have (a) a shadow checkpoint row (requires the 5-minute tick to have run inside the 24 h and 1 h windows — §P0.2-5 of the first report), (b) a legacy pregame view (§2), and (c) a decided final (ties void). Any one of those slipping on a slate pushes the gate past the season. Observations and shadow book references are also empty on any tick that Sportradar serves (first report, P0.3-6).

### 5.4 Options that keep pre-registration honest (choose before the first paired game settles)

**Status (2026-11-05): the owner chose (a); implemented as Task 106, criteria version `2026-11-05.1`, recorded as an amendment to D-134.**

The sample is empty today, so a versioned amendment now is still "declared before the sample". Options, not recommendations:

- **(a) Keep both criteria and treat 120 as a checkpoint, not a decision.** Add a pre-declared second look (e.g. end of 2027 week 8, ~n 260) with the same thresholds. Honest, slow.
- **(b) Replace criterion 3 at n = 120 with a one-sided 80% interval** (lower bound of Δ > 0). Minimum detectable improvement drops to ~0.011 at 120 games. Weaker evidence, declared as such.
- **(c) Raise criterion 2 to match criterion 3's power** (e.g. ≥ 0.015 at n = 120). Consistent, but 0.015 is at the top of what the replays show, so promotion becomes unlikely by design.
- **(d) Decide now that promotion on 120 games is not sought**, and make the gate "two consecutive seasons, each with interval clear of zero" (Task 086's own framing: "consistent, material out-of-sample improvement beyond uncertainty across seasons"). Slowest, strongest.

Whichever is chosen must be a new `PROMOTION_CRITERIA_VERSION` with the reason recorded in Task 087 and D-134. If nothing is chosen, the report will print `allMet: false` for most plausible outcomes at 120 games, which is at least honest, but the owner should know that in advance.

## 6. Smallest correction

### Step 0 — read-only report change (no new rows, no config) — **approved and implemented as Task 088 (D-135)**

Change `shadow-report.ts` only:

1. On each `PairedGame`, carry `legacyCreatedAt`, `shadowCreatedAt` and `gapHours = (shadowCreatedAt − legacyCreatedAt) / 3600`.
2. Report per checkpoint: pairs, median and 90th-percentile gap, and the count inside the declared windows (t1 ≤ 2 h, t24 ≤ 6 h — constants, versioned next to `PROMOTION_CRITERIA`).
3. Add a second `promotion` block, `promotionAligned`, computed on the windowed pairs only, and keep the existing block as "best available".
4. Tests: a legacy view 30 h before a t24 row is excluded from the aligned block and included in the best-available block.

Size: ~60 lines of code plus tests; touches one pure module and its test; no schema, no cron, no env. Risk: none to production; it only changes a public read.

Why first: it makes the decision in §4 a measurement, and it is the thing the roadmap's P0.4 scorecard needs anyway.

### Step 1 — a scheduled legacy checkpoint row (one write path; approve separately)

**Status (2026-11-05): approved by the owner and implemented as Task 103
(D-142), `server/src/lib/forecast/legacy-checkpoint.ts`.** The design
below is as approved; the exclusions in "Side effects to exclude
deliberately" are in place (`EVALUATION_SOURCES`).

Design (as approved):

- **Where:** `cron-live-sync.ts`, immediately after `recordShadowForecasts` returns. The shadow planner already decides exactly which (game, checkpoint) rows are new this tick; the same list drives the legacy call so the two rows share a timestamp to within the tick.
- **What:** for each new shadow (game, checkpoint), call `analyzeMarket(dbx, { providerEventId, outcomeIndex: 0 }, now, sink)` with a sink whose `source` is a new ledger value `"checkpoint"`, `action: "no_trade"`, `modelVersion: forecastModelVersion()`, and an `inputsSnapshot` that additionally records `checkpoint` and `hoursToKickoff` (so pairing can be by (game, checkpoint) exactly as shadow). Home side only (the away row is the complement and `homeViews` already flips).
- **Guard:** only when the shadow flag is on (so the two recorders are enabled together), never on delayed feeds, and only for games whose shadow row was written this tick (so a missed window is missed for both models, which keeps the sample symmetric).
- **Cost:** at most one `analyzeMarket` per (game, checkpoint) ≈ 32 calls per game week, each ~8 queries (catalog, records, injuries, events ×2, players, market overview). Comparable to one agent scan. The 2026-10-19 Neon quota lesson applies: these land on ticks that already touch Postgres, not on quiet ticks.
- **Pairing:** `shadow-report.ts` pairs shadow (game, checkpoint) with the `checkpoint` legacy row of the same (game, checkpoint); the "best available" pairing stays as a secondary table.
- **Side effects to exclude deliberately:**
  - `calibrationStatus` (`agent-sports-tools.ts:275-293`) counts _every_ settled record of the legacy model version toward the edge qualifier's `MIN_SETTLED_FOR_EDGE = 30`. Scheduled rows would reach 30 in two game weeks and flip the "forecast is uncalibrated" blocker without any human having looked at the games. **Filter `source = 'checkpoint'` out of that count** unless the owner decides otherwise.
  - `autonomyReadiness` and the slice report take all views (`calibration.ts:74-103`); same exclusion, or report the checkpoint rows as their own slice.
  - `modelVersion` for legacy is a hash of model id + system prompt + tool descriptions + weights (`model-version.ts`, `agent-chat.ts:924-932`), so every prompt edit starts a new legacy version. Pairing does not filter legacy by version, so this does not break pairing, but the per-version counts in the report will fragment. Worth knowing, not worth fixing here.
- **Schema:** `source` is `varchar(16)`; `"checkpoint"` fits; `FORECAST_SOURCES` gains one literal. No migration. The append-only trigger is unaffected.
- **Size:** ~120–150 lines including tests (planner reuse, sink context, two filters, pairing by checkpoint), one doc update (Task 087 §1 and §3), one decision note.

### Rejected alternatives

- **Reconstruct the legacy forecast at the checkpoint time offline.** `reconstruct.ts` rebuilds venue + record + form only; injuries, h2h and the book line are not reconstructible (its own header, and Task 081 §3). It would be a lower bound on legacy, which biases the comparison the same way the current pairing does.
- **Record legacy for both sides, every tick.** Volume without information; the away number is the complement.
- **Make the agent scan scheduled.** It would also write `scan` rows into the edge and readiness gates and run the LLM-facing scan path; Step 1 reuses only the deterministic estimator.

### Order and timing

1. Step 0 can go in any time; it is a read-only report change.
2. Run queries A–C after the first game week (from Monday 2026-11-09). Each week without Step 1 is ~15 games whose legacy rows are whatever user activity produced, and those games can never be made equal-information after the fact. If the owner is inclined to approve Step 1 at all, approving it before Week 11 (2026-11-12 TNF) preserves the most sample.
3. Choose §5.4 (a)–(d) and bump `PROMOTION_CRITERIA_VERSION` **before** the first paired game settles (first possible settle: TNF 2026-11-05 ends ~04:30 UTC 2026-11-06).

## 7. Open questions for the owner

1. Window constants for "equal information": is 2 h (t1) / 6 h (t24) acceptable to pre-declare, or should they be derived from how often injury rows change inside those windows (one SQL on `injuries` would show it)?
2. Should `checkpoint` rows count toward the edge qualifier's 30-settled calibration gate and autonomy readiness? Recommendation: no, at least until promotion is decided, because that gate feeds the trading narrative.
3. Which of §5.4 (a)–(d) is the gate going to be? Doing nothing is also a choice, but it should be a stated one.
4. Is one agent/analyst scan per game week a dependable assumption for the rest of 2026 (if yes, Step 0 alone may be enough; if no, Step 1 is the fix)?

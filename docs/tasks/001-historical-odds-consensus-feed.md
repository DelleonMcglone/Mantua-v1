# Task 001 — Historical odds and sportsbook consensus feed (Stage 1, P0)

Owner brief, 2026-11-15: "Set up a historical odds & sportsbook consensus
data feed." Provider approved the same day: **The Odds API, option B**
(US books plus the `eu` region for Pinnacle); evaluation in
`docs/audits/2026-11-15-historical-odds-providers.md`; decision D-152.
Branch `001-historical-odds-consensus-feed`.

## Task description

A pipeline that ingests historical and ongoing NFL sportsbook odds,
converts them to no-vig probabilities, computes a consensus probability per
game at every snapshot time, and stores all of it so the modelling code can
ask "what did the books believe at this moment" without looking ahead. It
is the baseline the quant engine is benchmarked against (Brier, log loss,
calibration) and the thing later signals must beat.

### What already existed (reused, not rebuilt)

| Need                                 | Where it lives                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| American odds → implied probability  | `americanToProbability` in `lib/sports/espn-odds.ts`                                                   |
| Proportional no-vig, tested          | `noVigHomeBps` in `lib/forecast/nflverse.ts` (the same rule, now generalised in `lib/odds/convert.ts`) |
| Canonical schedule, scores, ESPN ids | nflverse `games.csv` parser in `lib/forecast/nflverse.ts`                                              |
| Team abbreviation aliases            | `lib/sports/team-alias.ts` (`WSH→WAS`, `JAX→JAC`, `LAR→LA`)                                            |
| Retry with full-jitter backoff       | `backoffMs` in `lib/sports/resilience.ts`                                                              |
| Brier and log loss                   | `scoreSet` in `lib/forecast/scoring.ts` (exported for this task)                                       |
| One-book live observations           | `market_observations` (Task 081), unchanged                                                            |

### Delivered

- **Provider interface** `lib/odds/provider.ts` with one implementation,
  `lib/odds/the-odds-api.ts` (+ `the-odds-api-parse.ts`): historical
  snapshot at or before a timestamp, and the current board. Every field is
  read as `unknown` and validated; retries on 429 and 5xx with backoff; the
  `x-requests-remaining` header is returned so the backfill can stop before
  the monthly credit budget runs out.
- **Conversion** `lib/odds/convert.ts`: American and decimal odds to
  implied probability; de-vig by `proportional` (default) or `additive`;
  overround.
- **Consensus** `lib/odds/consensus.ts`: `median` (default), `mean`, and
  `weighted` (per-book weights, Pinnacle 3× by default) over the no-vig
  home probabilities, with the contributing books recorded.
- **Game identity** `lib/odds/team-map.ts` and `lib/odds/game-match.ts`:
  provider team names → Mantua team keys (relocations and renames
  included); events matched to the nflverse schedule by team pair and
  kickoff within a window, home/away swaps tolerated for neutral sites;
  `unmatched` and `ambiguous` results are stored in `game_mapping` and
  listed by the report, never dropped.
- **Look-ahead protection** `lib/odds/as-of.ts` (pure) and
  `lib/odds/read.ts` (SQL): `getConsensus(gameId, asOf)` returns only rows
  with `as_of <= asOf` **and** `as_of < kickoff`; the closing consensus is
  the last pre-kickoff row, the opening the first. Tests prove that
  future rows and in-play rows never leak.
- **Storage** migration 0039: `canonical_games`, `game_mapping`,
  `raw_odds_snapshots`, `no_vig_probabilities`, `consensus_probabilities`,
  `odds_snapshot_fetches`; natural unique keys so a re-run inserts nothing
  twice. Schema in `docs/architecture.md`.
- **Quality flags** `lib/odds/quality.ts`: single-book consensus,
  probability outside (0, 1), implausible overround, stale book quote,
  large gap between books, missing closing line.
- **Commands** (`npm run … -w @mantua/server`): `odds:backfill`,
  `odds:incremental`, `odds:report`, `odds:baseline-nflverse`.

## Success criteria

- [ ] Six NFL seasons (2020–2025) ingested; ≥95% of regular-season games
      matched to canonical ids with a closing-line consensus. **Waits on
      the API key** (`ODDS_API_KEY`, paid plan); everything else below
      runs against fixtures.
- [x] `get_consensus(game_id, as_of)` returns correct, leak-free results,
      proven by tests (pure selectors and the SQL predicate).
- [x] Coverage and data-quality report command exists and its numbers are
      computed from the stored raw rows, with the flags above.
- [x] A market-only Brier / log loss baseline is computed: from nflverse
      closing lines today (free, recorded below), and from the closing
      consensus once the backfill has run.
- [x] Sample join with the model's predictions for one season: the report
      pairs reconstructed forecasts (Task 079 replay) with the consensus
      at or before each forecast's time.
- [x] Typecheck, lint (`--max-warnings 0`), Prettier, full server suite.

## Failure conditions

- Any look-ahead leakage in historical queries — guarded by the two-part
  predicate and the tests in `as-of.test.ts` and `read.test.ts`.
- Silent drops of unmatched games or bad odds — unmatched events and
  schedule games without odds are rows and report lines; a quote that
  does not parse is a counted `rejected` row in the fetch ledger.
- Hardcoded keys — none; `ODDS_API_KEY` from the environment, blank in
  `.env.example`.
- Integration code before the provider was approved — the evaluation was
  committed first (18093c4); the owner approved on 2026-11-15.

## Edge cases

- **No odds from some books:** consensus uses the books present;
  `book_count` and `books` say which; one book → `single_book` flag.
- **Postponed / rescheduled games:** the provider issues a new event id
  when kickoff moves by more than eight hours; both ids map to one
  canonical game by team pair within the 72 h window, and "pre-game" is
  always relative to the canonical (final) kickoff.
- **Ties:** scored games exclude ties from Brier / log loss and count them.
- **Pick'em lines:** −110 / −110 → 0.5 / 0.5 under both de-vig methods.
- **Odds after kickoff:** a snapshot taken at or after the canonical
  kickoff is stored with `in_play = true` and excluded from consensus.
- **Playoff games:** `season_type = POST`, included in the ingest; the
  ≥95% criterion is measured on regular season as the brief says.
- **Duplicate snapshots:** natural unique keys + `ON CONFLICT DO NOTHING`
  on raw and no-vig rows; consensus rows upsert.
- **Time zones:** every timestamp is `timestamptz` and written in UTC;
  nflverse Eastern kickoffs are converted with the DST-aware helper.
- **Neutral sites:** the schedule's home designation is canonical; a
  provider that swaps home/away is matched and flagged
  `home_away_swapped`.
- **Relocations and renames:** Oakland → Las Vegas, San Diego → LA
  Chargers, St. Louis → LA Rams, Washington's two renames; nflverse's
  historic abbreviations (OAK, SD, STL) land on the same keys.

## Implementation checklist

- [x] Provider evaluation and approval (Stage 1 gate)
- [x] Task doc, D-152, schema and migration 0039
- [x] `convert.ts` (tests first)
- [x] `consensus.ts`, `quality.ts` (tests first)
- [x] `team-map.ts`, `game-match.ts` (tests first)
- [x] `as-of.ts`, `read.ts` (leak tests first)
- [x] `provider.ts`, `the-odds-api.ts`, `snapshot-plan.ts`, `schedule.ts`
- [x] `rows.ts`, `store.ts`, backfill / incremental / report scripts
- [x] nflverse closing baseline 2020–2025 (numbers below)
- [x] README, `docs/architecture.md`, `.env.example`
- [ ] Owner: buy the plan, set `ODDS_API_KEY`, run `odds:backfill`, paste
      the coverage report here

## Market-only baseline from nflverse closing lines (2026-11-15)

Computed by `npm run odds:baseline-nflverse -w @mantua/server -- seasons=2020-2025`
from the public `games.csv` (one closing moneyline per game, no book named;
proportional no-vig; ties excluded). This is the cross-check the closing
consensus will be compared with.

| Season | Games | With closing ML | Scored | Ties | Brier  | Log loss |
| ------ | ----- | --------------- | ------ | ---- | ------ | -------- |
| 2020   | 256   | 256             | 255    | 1    | 0.2018 | 0.5901   |
| 2021   | 272   | 272             | 271    | 1    | 0.2169 | 0.6216   |
| 2022   | 271   | 271             | 269    | 2    | 0.2108 | 0.6085   |
| 2023   | 272   | 272             | 272    | 0    | 0.2187 | 0.6274   |
| 2024   | 272   | 272             | 272    | 0    | 0.2002 | 0.5875   |
| 2025   | 272   | 272             | 271    | 1    | 0.2121 | 0.6094   |

Regular season only (nflverse carries a closing moneyline for every one of
these games; 2022 has 271 because Buffalo–Cincinnati was cancelled). Read:
the market's closing line scores a Brier of roughly 0.20–0.22 per season,
the number the estimator has to beat and the figure the closing consensus
from the feed should reproduce within noise.

## Out of scope

- Any change to the estimator, the trade rules or user-facing probability.
- Wiring `odds:incremental` to cron-job.org (owner's hands; the command
  is the unit the job calls).
- Spreads and totals **consensus**: the raw rows are stored, the no-vig
  and consensus tables are moneyline only in Stage 1.

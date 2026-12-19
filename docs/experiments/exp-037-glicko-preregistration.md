# EXP-037: Glicko-2 vs Elo on the schedule leagues, pre-registration

**Registered:** 2026-12-19, before any Glicko code exists and before any Glicko forecast has been made. The commit that adds this file to `main` is the registration time. Later changes are dated amendments at the end; nothing above them is edited.
**Origin:** proposal P-7 of `docs/audits/2026-12-18-open-source-integration-phase-0.md` (Elote candidate). The plan allows rating work only for methods Mantua does not have, under a new hypothesis. Elo itself is not re-tested here; it is the comparator.
**Role:** confirmatory, one Holm-corrected family.
**Scope:** Glicko-2 only. TrueSkill and Bradley-Terry, also named in P-7, would be separate entries.

## Question

Does Glicko-2, which carries an uncertainty (rating deviation, RD) for every team and forecasts more cautiously when ratings are uncertain, score better than Mantua's schedule-league Elo on the same games? The audit's hypothesis is that it does so **early in a season**, when Elo's single number is weakest.

## Why historical, not against the market

A Glicko-vs-market test needs stored sportsbook lines. For these leagues, lines exist only since the schedule sync began storing them in mid-December 2026. The 2026-12-16 shadow report pairs at most 27 backtest games with a line in any league. So:

- **This study (EXP-037)** compares Glicko-2 with Elo **on outcomes only**, using the stored team history. Both models' settings are fixed in advance and neither is fit to the data, so the whole window is evaluation data.
- **The market question** is answered prospectively, only for leagues that pass here: Glicko-2 is added as a shadow version and judged by the existing rule v2 against the line (see Decision rule). That later judgement belongs to rule v2's count, not to this entry.

Nothing here is shown, used for a pick or traded on (D-163).

## Models (fixed now)

Both models see the same games in the same order and forecast every game of day _d_ (UTC) from ratings built from finals of days before _d_ only.

### Comparator: Elo, as the shadow v1/v2 model

`LEAGUE_ELO_PARAMS` (`lib/forecast/schedule-elo/model.ts`, unchanged): the same K, home advantage, margin-of-victory multiplier, off-season carry after a gap of more than 60 days, minimum games and soccer draw share as the shadow models. The finals of day _d_ are folded in start order after day _d_'s forecasts are made.

### Candidate: Glicko-2 (Glickman, "Example of the Glicko-2 system", 2013)

- Scale: μ = (r − 1500)/173.7178 and φ = RD/173.7178. Elo's rating points mean the same thing on this scale, because 173.7178 = 400/ln 10.
- Start: r = 1500, RD = 350, volatility σ = 0.06. System constant τ = 0.5. Volatility iteration: Illinois method, ε = 10⁻⁶ (the paper's).
- **Rating period = one UTC day.** All of a team's finals on day _d_ update it together from its pre-day rating (the paper's period update).
- Idle days: a team's φ grows as φ² + σ² per idle day, folded in lazily on its next appearance. This is the paper's no-games step applied once a day.
- Home advantage: the league's Elo `home` points (÷173.7178) added to the home side's μ in both the expected-score and update formulas. Neutral games: none. Team history has no neutral flag, so the stored home side is used for both models alike.
- **Same off-season carry as Elo:** after a gap of more than 60 days, μ keeps `carry` of its distance from 1500. So the off-season handling is the same, and the RD mechanism is the difference under test.
- No margin of victory: Glicko-2 updates on win, draw or loss only (s = 1, ½, 0). This is part of the method as published; it is not adjusted.
- **Forecast:** P(home) for two-way leagues is E = 1 / (1 + exp(−g(√(φ_h² + φ_a²)) · (μ_h + H − μ_a))), with g(φ) = 1/√(1 + 3φ²/π²). This is the predictive form that widens toward ½ when either side is uncertain, and it is where the hypothesis lives. Soccer uses the same three-way split as the Elo model: P(draw) = D · 4E(1−E), D = 0.26, P(home) = E − ½P(draw).
- Minimum games: the same `minGames` as Elo, so both models forecast the same games.

Implementation: new TypeScript in `server/src/lib/forecast/glicko/` (no Python, so proposal P-1 is not needed). It must reproduce the paper's worked example before any run: r = 1500, RD = 200 against three opponents gives r′ ≈ 1464.06, RD′ ≈ 151.52, σ′ ≈ 0.05999. Frozen model families are not edited; Elo's functions are imported only.

## Data (fixed now)

- **Source:** `team_game_stats` in production, read-only, only from sources the registry allows for `model_training`: SportsDataverse (NBA, WNBA, NCAAM, NCAAW, NHL, NCAAF/ESPN), Retrosheet (MLB) and openfootball (big five; Liga MX, MLS, Champions League, Europa League under OD-12 extended). Every source is checked with `assertUse(source, "model_training")` before the read. The NFL is out: it has its own model families, vault and gates, and an NFL Glicko would be a separate entry.
- One final per game, keyed and filtered as the shadow v2 model's history loader does (`schedule-elo/history.ts`); preseason is left out.
- **Burn-in:** every stored game before 2016-08-01, used to build ratings and never scored.
- **Scored window:** games starting from **2016-08-01** up to but not including **2026-08-01**, which is ten seasons for every league with that much history. The current 2026–27 seasons are excluded, so this study does not overlap the live shadow record.
- **Scored games:** games where both models issue a forecast. Two-way leagues: a game with equal stored scores is excluded and counted. Soccer: the stored full-time score decides home, draw or away. Where a source's stored score may include extra time (cup knockouts), the count of such games is reported, not changed.
- A league enters the confirmatory family only if it has **at least 300 scored games** (rule v2's minimum). Leagues below that are reported and not tested.
- **Holdouts:** none. Neither model is tuned, so there is nothing a holdout would protect. The vault is NFL only and is not touched.

## Outcomes and metrics

- **Primary:** multi-class Brier, as in `schedule-elo/report.ts` `brier` (two-way: both sides counted; soccer: three classes). d = Brier(Glicko-2) − Brier(Elo) per game; negative favours Glicko-2.
- **Secondary (descriptive):** log loss; calibration intercept and slope on the home result; ECE (ten bins); Glicko's mean RD at forecast time.
- **Uncertainty:** a bootstrap that resamples whole days (clusters are league + UTC day), as rule v2 does: 2,000 resamples, seed **20261219**, 95% percentile interval, two-sided p = 2·min(P*(d̄* ≥ 0), P*(d̄* ≤ 0)) with the +1 correction, capped at 1.

## Confirmatory family (Holm, α = 0.05, two-sided)

- **H-_league_:** one test per league with at least 300 scored games: mean d over all its scored games.
- **H-early:** one pooled test over every league in the family, on **early-season games**: a game where either side has played 10 or fewer finals since its last gap of more than 60 days (its season so far). Clusters are league + day.

Holm runs across all of these tests together.

## Practical threshold (fixed now)

Large samples (MLB has about 24,000 games in the window) make tiny differences significant. A test counts as **Glicko-2 better** only if Holm p ≤ 0.05 **and** the mean d ≤ −0.0005 Brier. A significant d between −0.0005 and +0.0005 is reported as "no practical difference". A significant d > 0 is "Glicko-2 worse".

## Expectation, stated before the run

Glicko-2 ignores the margin of victory, which Elo's multiplier uses, so in high-scoring sports (NBA, college basketball) **Glicko-2 is expected to be no better and probably worse** overall. The most plausible place for a Glicko-2 advantage is **H-early**, through its more cautious forecasts when ratings are uncertain. A null or negative result is recorded as such.

## Decision rule (fixed now)

- **No production or display change, whatever the result** (D-163). Neither model's number is shown.
- For each league where Glicko-2 is better (as defined above): add it as a **shadow** version (`glicko-league-v1-<league>-…`) beside Elo v1/v2, under the existing `SCHEDULE_SHADOW_MODELS` switch, at the same 24 h and 1 h checkpoints. From then on it is judged against the sportsbook line by rule v2 (300 paired games, Holm across every league and version, calibration slope and intercept). Promotion stays the owner's.
- If only H-early passes: record it. A shadow version that uses Glicko-2 only early in a season would be a new design and a new pre-registration, not something decided here.
- Leagues where Glicko-2 is not better get no shadow version. The result is recorded in `registry.json`, negative or inconclusive.

## Run

- A read-only script (`server/src/scripts/glicko-study.ts`, one READ ONLY transaction) and a `workflow_dispatch` workflow using the `DATABASE_URL` secret, because the team history is in production only. Like `devig:study`, the script refuses to run unless this file is on `origin/main`.
- Unit tests (the paper's worked example, the predictive formula, idle-day RD growth, carry, same-day periods, a test that no game's forecast uses a final from its own day or later) must pass before the run.
- Results: `docs/experiments/exp-037-glicko-results.md` and a JSON artifact (config, seed, per-league counts, every exclusion, git commit).

## Amendments

None.

# 2026-11-03 — NFL team-strength foundation (Task 085)

Owner: the brief "Mantua NFL Team Strength Foundation" with "Inspect the
current repository… Implement the proposed team strength foundation
incrementally… Preserve all existing production functionality… Run
chronological backtests and report whether the proposed models outperform
Mantua's existing independent forecast. Stop for my approval before
enabling any new model in production."

Delivered as Task 085 (`docs/tasks/085-team-strength-foundation.md`):
audit and verified data inventory (nflverse schedules and play-by-play
with EPA, 2024–2026, free, terms unverified); point-in-time
TeamStrengthSnapshot with leakage tests; Candidate 1 Elo (seeded,
regressed, neutral-site aware) and Candidate 2 opponent-adjusted
efficiency (ridge margin → logistic); chronological replay train 2024 /
select 2025 / holdout 2026 weeks 1–8 with bootstrap intervals, ablations
and a separate market-anchored path; flag TEAM_STRENGTH_MODEL_ENABLED
unset; no production change. Result: Elo −0.0137 Brier vs legacy on the
holdout (interval through zero), ≈ legacy on 2025; efficiency mixed;
the preseason prior is the component that matters. Both candidates put
Seattle at 61–62% for Bears at Seahawks from pregame data. Recommendation:
shadow-mode Elo, gather a third season; do not enable. Decision D-133.

Owner, after Bears at Seahawks (Chicago won 34–17 while the legacy model
had Chicago 63% against markets at 60–62% for Seattle): "what actually
happened… Why does it consistently underweight home-field advantage?"
Answered from the box score (Seattle 1-of-11 on third down, 25 minutes
of possession, Darnold 31 QBR) and the data: home teams won 52.1% in 2026
through week 8 while the market priced 56.1%; the legacy model's home
residual is +0.007; the lean is an anti-favourite lean from
under-separation, not an anti-home lean.

Owner then listed five validations (favourite calibration by market band,
the prior's contribution, directional bias, out-of-sample persistence,
trading relevance) with "the priority is a stronger independent estimate
of team quality, not agreement with sportsbooks." → Task 086
(`docs/tasks/086-team-strength-validation.md`,
`npm run team-strength:validate`): favourites under-rated by ~10 points
home and away; the prior helps only with in-season updates (Elo); Elo
never worse than legacy across 2024–2026 and better in 2024 with an
interval clear of zero; leakage sentinel passes; no model's disagreement
with the market is predictive. Production unchanged; shadow Elo still
awaits approval.

Owner decision: merge #182, enable Elo in shadow mode, keep legacy as the
production baseline; five requirements (shadow, immutable forecasts with
lineage, calibration monitoring, disagreement analysis, criteria declared
first) and the note that the leakage sentinel is a positive control, not
a proof. → Task 087 (`docs/tasks/087-shadow-elo.md`), D-134.

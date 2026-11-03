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

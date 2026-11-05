# Task 106 — Promotion criteria 2026-11-05.1: two pre-declared looks (option (a))

Owner, 2026-11-05: "Go with option (a) and bump the criteria version."

## Task description

`docs/audits/2026-11-04-forecast-pairing-investigation.md` §5.4 showed
that the predeclared gate's criterion 3 (95% interval excludes zero) at
n = 120 needs an observed improvement of about 0.0166, three times the
0.005 criterion 2 asks for, so a decision at 120 games would mostly be a
decision not to promote on noise. Option (a): keep both criteria, treat
120 as a checkpoint, and pre-declare a second look with the same
thresholds.

- `promotion-criteria.ts`: `PROMOTION_CRITERIA_VERSION = "2026-11-05.1"`;
  every threshold unchanged; `PROMOTION_LOOKS` = first look at 120
  (checkpoint, does not decide), second look at 260 (decides);
  `lookFor(paired)`; `PromotionStatus` gains `look` and `promotable`
  (`allMet` at a look that decides). Criterion 1's wording names both
  looks.
- `scorecard.ts`: the promotion headline names the look and whether
  promotion is proposed; reports rendered before this task print no
  look line.
- Docs: D-134 amendment, Task 087 §5, investigation §5.4 status.

Chosen before the first paired game settled (first candidate: Jaguars at
Ravens, 2026-11-06 01:15 UTC).

## Success criteria

- [x] Version is `2026-11-05.1`; thresholds identical to `2026-11-03.1`.
- [x] n < 120: look "collecting", not promotable. n in [120, 260): look
      "first look", `allMet` can be true, `promotable` false. n ≥ 260:
      "second look", `promotable` equals `allMet`.
- [x] The scorecard prints the look line for new reports and nothing for
      older JSON inputs.
- [x] typecheck, eslint --max-warnings 0, prettier; promotion-criteria,
      shadow-report, scorecard, calibration and venue-benchmark test
      files pass.

## Failure conditions

- Any threshold changed — none.
- Promotion proposed at the first look — guarded by a test.

## Out of scope

- The promotion decision itself (owner's, D-134).

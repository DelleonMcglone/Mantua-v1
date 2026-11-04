# Task 088 — Equal-information pairing in the shadow report (Step 0)

Owner decision, 2026-11-04: of the two-step correction proposed in
`docs/audits/2026-11-04-forecast-pairing-investigation.md` §6, approve
**Step 0 only** — a read-only report change. No new ledger rows, no cron,
no configuration, no change to what the agent, the edge qualifier or
trading read. Step 1 (a scheduled legacy checkpoint row) stays unapproved
until the first game week's alignment data has been read.

## Task description

`/api/calibration.shadow[]` pairs each settled shadow Elo row with the
legacy model's latest pregame view of the same game. The two views can be
formed days apart; the legacy estimator's inputs (injury reports, starting
quarterback, records) move through the week while Elo's finals do not, so
a stale legacy view is a comparison under unequal information, biased
against legacy. The report now says how far apart each pair's views were
and judges the predeclared promotion criteria a second time on the pairs
formed inside a declared window.

## Success criteria

- [x] Every `PairedGame` carries `shadowCreatedAt`, `legacyCreatedAt` and
      `gapHours` (shadow − legacy, two decimals, positive when the legacy
      view is older).
- [x] Alignment windows are constants declared before any paired game has
      settled, versioned (`ALIGNMENT_WINDOWS_VERSION = "2026-11-04.1"`):
      t24 ± 6 h, t1 ± 2 h, measured either direction; an unknown checkpoint
      never aligns.
- [x] The report adds `alignmentVersion`, `alignment[]` (per checkpoint:
      pairs, aligned, window, median and p90 gap), `pairedAligned`, and
      `promotionAligned` (the same six criteria, same thresholds, on the
      aligned pairs only).
- [x] The existing `promotion` block (every pair, "best available") is
      unchanged in content; the criteria are evaluated by one function
      (`evaluatePromotion`) for both blocks, so the thresholds cannot drift
      apart.
- [x] Tests: a legacy view 90 minutes before a t1 row aligns; one 7.5 h
      before does not; a 30 h-old view against a t24 row stays in the
      best-available pairing and leaves the aligned one; summary quantiles;
      the best-available block does not change when aligned pairs are added.
- [x] Typecheck, lint (`--max-warnings 0`), Prettier and the full server
      suite green.

## Failure conditions

- Any change to which rows are written, by whom, or when — out of scope.
- A change to `PROMOTION_CRITERIA` thresholds or version — not made; the
  §5.4 decision in the investigation note is the owner's and is still open.
- A client change — none; nothing in `client/` reads the shadow report.

## Edge cases

- No pairs: `alignment` is `[]`, `pairedAligned` 0, `promotionAligned`
  prints `0` paired and `—` elsewhere.
- One aligned pair: Brier difference exists, the bootstrap interval is null
  (needs ≥ 2), criterion 3 reads `—` / `null`.
- A shadow row whose `inputsSnapshot.checkpoint` is missing: paired as
  before, reported under `unknown`, never aligned.
- A legacy view formed _after_ the shadow row but before kickoff: the gap
  is negative; aligned only inside the same window (symmetric by design —
  a legacy view with hours more information than the shadow row is no more
  an equal-information pair than a stale one).

## Implementation checklist

- [x] `shadow-alignment.ts` — windows, gap, `isAligned`, `alignmentSummary`.
- [x] `promotion-criteria.ts` — `evaluatePromotion(PromotionEvidence)`.
- [x] `shadow-report.ts` — gap fields on pairs, `scorePairs` shared by both
      blocks, the four new report fields.
- [x] `shadow-alignment.test.ts`, `shadow-report.test.ts` extended.
- [x] Docs: this file, `docs/tasks/087-shadow-elo.md` §3, D-135 in
      `docs/decisions/v2-open-decisions.md`, prompt history, the audit note.

## Reading the first result

After the first game week (from 2026-11-09), `alignment[]` per checkpoint
says whether the legacy rows user activity produced sit inside the window.
If most `t1` pairs do not, Step 1 is the fix; if they do, this change is
sufficient and no scheduled writer is needed. The 120-game gate's own
power problem (investigation note §5) is unchanged by this task.

## Out of scope, recorded

- `calibrationStatus` (edge gate) and `autonomyReadiness` are untouched.
- The external review steps in the owner's process (o3 pre-review, Gemini
  code review via the `llm` CLI) were not run: the CLI is not available in
  this environment. The change is 1 new pure module (~90 lines), one
  refactor and tests.

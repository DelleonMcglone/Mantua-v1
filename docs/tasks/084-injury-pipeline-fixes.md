# Task 084 — Three pipeline fixes behind the Bears–Seahawks gap

Owner, 2026-11-03: "fix the three pipeline issues" found while attributing
the agent's 36.7% for Seattle against a 60.4% feed line (prompt history
`2026-11-03-injury-pipeline.md`). These are input-pipeline corrections,
not weight changes; the model-version hash changes because the injury
rule's shape changed (D-132).

## 1. A questionable backup quarterback was charged as the starter

The estimator gave every quarterback on the report the quarterback
weight. Drew Lock, listed questionable, cost Seattle 250 bps.

**Fix.** `lib/sports/roster-rules.ts` — `starterQuarterbackId(roster)`:
the team's quarterback with the most passing volume in the provider's
season stats (`players.seasonStats`, any key matching passing
attempts/yards/completions). Null when no quarterback carries a passing
stat: unknown, not guessed. `sideFacts` stamps `isStarter` on each
injury. The estimator rule (D-132): the quarterback weight applies when
`isStarter` is true; a known backup counts as an ordinary player; when
unknown, an out/doubtful/IR quarterback keeps the weight (D-124's case, a
team rarely lists a backup as out) and a questionable one counts as a
player (a questionable backup is the common case). The rationale names
which branch applied.

## 2. The report date restarted every week, so D-127 never fired

`planInjuryTransitions` resolves an open row and opens a new one when the
note changes ("Wed DNP" → "Thu DNP"), and the new row's `reportedAt`
defaulted to now. Every injury on every team showed zero games since its
report; an absence from week 3 was charged again in week 9.

**Fix.** The open-row read carries `reportedAt`; when the planner re-opens
a report with the **same status** and a different note, it attaches
`carriedReportedAt`, and `applyInjuryPlan` writes it. A changed status is
a new absence and starts fresh. From the next injury ingest, long-standing
absences are recognised and stop being double-counted. Rows already on
file keep their current dates until their next transition.

## 3. Preseason finals leaked into margin, form and head-to-head

`sideFacts` took every final on file: Seattle's margin counted 11 games
against a 7-game record. The point-differential term is off (D-126) so the
number did not move today, but form and head-to-head read the same list,
and the margin term will be re-evaluated one day.

**Fix.** Events now carry `season_type` from the feed (migration 0035,
written by `upsertEvents`); `regularSeasonFinals` drops preseason finals
from record-derived inputs, form, margin and head-to-head. Unknown season
type is kept. Rows ingested before this deploy have null season type until
the feed re-describes them; preseason rows from August will be labelled on
their next poll or can be left, since they are more than five finals back
for every team.

## Effect on the reference game

With the starter rule alone, Seattle's injury charge drops from 1000 to
800 bps (Lock questionable: 250 → 50) and the forecast from 36.7% to
38.7%. The remaining 21.7-point gap to the feed is the team-strength
finding of Task 083 (D-131), not a pipeline defect.

## Tests

`roster-rules.test.ts` (season filter; starter by passing volume; unknown
is null), `sports-intelligence-starter.test.ts` (backup, starter, unknown
× status, D-124 preserved), `ingest.test.ts` (carry on note change, no
carry on status change), the estimator's existing questionable-quarterback
case updated to the new rule. Typecheck and lint clean.

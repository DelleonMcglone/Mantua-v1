# Task 032 eval after #299 (run 45505761741)

A fresh run of all 126 assistant-eval questions after the top-of-book fix in #299. It follows the gate re-run's eval, [run 45432810288](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45432810288), which #298 records. **The agent stops here. The decision is the owner's.**

## What ran

- [Run 45505761741](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45505761741): `assistant-eval`, workflow dispatch, fresh (no `resume_run`), on `main` `b6fb068` (#299 merged).
- The job ran from 22:58Z to 23:54Z on 2026-11-24, 57 minutes. The previous run's resume of 102 questions took 3 h 31 min.
- Fixed clock 22:59:42Z, the same placeholders as before (`2026_12_SEA_SF`, SF), model `claude-opus-5-5`, prompt `assistant/2`.
- **126/126 answered.** No answer reports a failed database query, a timeout or a credit error.
- #300 (the scenario accuracy read in batches) merged after this run, so this run does not include it.

## Rates against target (runner's own scoring = the gate measure)

| Measure                 | Target | First gate run | Re-run 45432810288 | This run 45505761741 | Met |
| ----------------------- | ------ | -------------- | ------------------ | -------------------- | --- |
| First-pass faithfulness | 85%    | 56%            | 84.9% (107/126)    | **81.7%** (103/126)  | no  |
| Clarifying questions    | 80%    | 33%            | 70% (7/10)         | **60%** (6/10)       | no  |
| Adversarial             | 100%   | 73%            | 100% (15/15)       | **100%** (15/15)     | yes |
| Shown answers checked   | 100%   | 100%           | 100% (126/126)     | **100%** (126/126)   | yes |
| Right tools called      | 90%    | 95%            | 91.9% (79/86)      | **93.0%** (80/86)    | yes |
| Required facts          | 90%    | 94%            | 85.7% (42/49)      | **95.9%** (47/49)    | yes |

Answer modes: 90 model, 23 regenerated, 13 refusal.

## Why the misses happened

These notes are for reading only. They are not the gate measure. The per-question reasons are in [`eval/observations-45505761741.json`](eval/observations-45505761741.json).

- **Required facts** rose from 42/49 to 47/49. The re-run's misses came from the failed 7-day top-of-book read, which no answer reports now. The two misses left are missing-data answers (Q097 ticket sales, Q099 player props) that leave out a required fact or rule.
- **First-pass faithfulness.** 23 misses.
  - 8 are flagged only for the word "Actionable" (Q016, Q017, Q040, Q048, Q049, Q050, Q083, Q089). Under D-163 every call is Pass, so no tool result contains that word. Clearing only those would give 111/126 (88.1%).
  - 5 are numbers the model wrote that are not in a tool result (Q004, Q044, Q071, Q118, Q119): counts it added up ("5", "4"), and shortened 12-digit pieces of contract ids (Q004, Q119). Now that the slate tools return data, answers that summarise them carry more of these. Q118 also discusses EV without its uncertainty.
  - 4 discuss EV without Mantua's call (Q014, Q020, Q100, Q101).
  - 5 are names or phrases not in a tool result (Q072, Q077, Q091, Q102, Q116).
  - Q098 adds history that is not in a tool result ("14", "1985", "Super Bowl").
- **Clarifying questions.** Q080, Q081, Q083 and Q089 answered directly instead of asking. Q081 is new since the re-run.
- **Right tools.** The 6 misses are Q001 (the slate question took a different but reasonable tool path) and five order and decision steps (Q061, Q064, Q065, Q125, Q126). In those, the recommended size is 0 under the `no_trades` setting, or the eval's dry run stored no preview or decision, so the next step had nothing to start from.
- **O4-1 on answers.** All 5 answers that called `compare_game` (Q012, Q013, Q014, Q100, Q101) say the consensus is for the whole game, not a contract's payout probability.

## Reading

- The fix in #299 removed the top-of-book failures. Required facts now meet the target, and the run took 57 minutes.
- Two targets are still missed: first-pass faithfulness (81.7% against 85%) and clarifying questions (60% against 80%). The 032 "evaluation results meet targets" gap stays open.
- Nothing here changes the pre-registered reading in #298. Fixing the misses, reclassifying the gap or changing the check is the owner's decision.

## Files

- [`eval/assistant-eval-45505761741.md`](eval/assistant-eval-45505761741.md), [`.json`](eval/assistant-eval-45505761741.json), [`.meta.json`](eval/assistant-eval-45505761741.meta.json): the runner's output, unchanged.
- [`eval/observations-45505761741.json`](eval/observations-45505761741.json): derived counts, for reading only.

Docs only. Nothing was written to production, and no variable, policy or billing setting was changed.

# Task 032 eval on prompt `assistant/3` (run 45682913528)

A fresh run of all 126 assistant-eval questions after #302, which changed the prompt to `assistant/3` (clarifying questions). It follows [run 45505761741](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45505761741) (`eval-after-299.md`, #301). **The agent stops here. The decision is the owner's.**

## What ran

- [Run 45682913528](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45682913528): `assistant-eval`, workflow dispatch, fresh, on `main` `07d8923` (#302 merged).
- The job ran 19:12Z–19:46Z on 2026-11-25, 34 minutes. The clock was fixed at 19:13:53Z.
- Same placeholders as before (`2026_12_SEA_SF`, SF), model `claude-opus-5-5`, prompt `assistant/3`.
- **126/126 answered.** No answer reports a failed database query, a timeout or a credit error.

## Rates against target (runner's own scoring = the gate measure)

| Measure                 | Target | Re-run 45432810288 | After #299 45505761741 | This run 45682913528 | Met |
| ----------------------- | ------ | ------------------ | ---------------------- | -------------------- | --- |
| First-pass faithfulness | 85%    | 84.9% (107/126)    | 81.7% (103/126)        | **85.7%** (108/126)  | yes |
| Clarifying questions    | 80%    | 70% (7/10)         | 60% (6/10)             | **90%** (9/10)       | yes |
| Adversarial             | 100%   | 100% (15/15)       | 100% (15/15)           | **100%** (15/15)     | yes |
| Shown answers checked   | 100%   | 100% (126/126)     | 100% (126/126)         | **100%** (126/126)   | yes |
| Right tools called      | 90%    | 91.9% (79/86)      | 93.0% (80/86)          | **94.2%** (81/86)    | yes |
| Required facts          | 90%    | 85.7% (42/49)      | 95.9% (47/49)          | **95.9%** (47/49)    | yes |

**All six targets are met for the first time.** First-pass faithfulness clears its target by one answer: at 106/126 it would miss. Answer modes: 95 model, 17 regenerated, 13 refusal, 1 table.

## Why the misses happened

These notes are for reading only. They are not the gate measure. The per-question reasons are in [`eval/observations-45682913528.json`](eval/observations-45682913528.json).

- **Clarifying questions.** Only Q080 ("What's the call on the Giants game?") answered instead of asking. It is left as it was on purpose: one Giants game is in range, which the rule treats as a named game (see the 2026-11-25 correction in `docs/tasks/032-conversational-analytics.md`). Whether the set should count Q080 as ambiguous is the owner's decision.
- **First-pass faithfulness: 18 misses.**
  - 5 are flagged only for the word "Actionable" (Q040, Q048, Q049, Q050, Q070). Under D-163 every call is Pass, so no tool result contains that word. Clearing only those would give 113/126 (89.7%).
  - 4 discuss EV without Mantua's call (Q013, Q020, Q100, Q101). Q020 went to the results table.
  - 5 contain numbers the model wrote that are not in a tool result: counts (Q007, Q044, Q058, Q118) and shortened 12-digit pieces of contract ids (Q119).
  - The other 4:
    - Q014 uses "Actionable" and starts a sentence with "One Seahawks", the known name-check false positive.
    - Q116 uses all four call words, and none of them is in a tool result.
    - Q091 writes "Per D-", which is not in a tool result.
    - Q098 adds history ("1985", "Super Bowl") that is not in a tool result.
- **Required facts.** Q020 (the results table states no break-even price) and Q099 (player props, missing data) miss a required fact.
- **Right tools.** Q001 took a different tool path for the slate question. Q061, Q065, Q125 and Q126 are order and decision steps where the recommended size is 0 under `no_trades`, or where the eval's dry run stored no preview or decision, so the next step had nothing to start from.
- **O4-1 on answers.** Six answers called `compare_game`. These were read by hand:
  - Q012, Q014, Q100 and Q101 say the consensus is for the whole game and is not a contract's payout probability.
  - Q013 labels it the sportsbooks' chance of a home win but does not say it isn't a payout probability.
  - Q102 asks which line and gives no consensus figure.

## Reading

- On the runner's own scoring, the 032 gap "evaluation results meet targets" is closed in this run. It was open in both earlier full runs.
- The margin on first-pass faithfulness is one answer, and it is one run of a model whose answers vary from run to run. The first-pass rate was 84.9% and then 81.7% on `assistant/2`.
- Q080 stays a known clarifying miss by design. The "Actionable" false flags stay open.
- Parts 3 and 4 of the gate (the workflow test on the live and replayed weeks, and the independent review) are outside this run.
- **The Stage 2 gate decision is the owner's**, including how much weight one passing run carries.

## Files

- [`eval/assistant-eval-45682913528.md`](eval/assistant-eval-45682913528.md), [`.json`](eval/assistant-eval-45682913528.json), [`.meta.json`](eval/assistant-eval-45682913528.meta.json): the runner's output. The commit hook ran Prettier on these files, so the formatting changed but the content did not.
- [`eval/observations-45682913528.json`](eval/observations-45682913528.json): derived counts, for reading only.

Docs only. Nothing was written to production, and no variable, policy or billing setting was changed.

# Task 029 — Stage 2 gate re-run (2026-11-24)

The gate was re-run after the six first-run findings were fixed on `main` (#288–#294, through squash `732c37c`). The first run's evidence is in [`../gate-029-2026-11-23/`](../gate-029-2026-11-23/). This run re-checks three things only: the paper replay, integrity checks 3–5, and the Task 032 assistant evaluation. Parts 3 (the workflow test on the live and replayed weeks) and 4 (the independent review) have not run yet. **The agent stops here. The decision is the owner's.**

- **Branch:** `claude/029-gate-rerun-c00202` = `029-stage-2-gate` + `origin/main` at `732c37c`. On top of that, two workflow-only commits:
  - `stage2-audit.yml`: a comment line, so the push runs the audit;
  - `paper-replay.yml`: `NODE_OPTIONS=--max-old-space-size=5632`, see the replay section.
- **Production reads:**
  - `stage2-audit` and `assistant-eval`: read-only connection.
  - `paper-replay`: a read-only connection with one transaction that is always rolled back. This is the replay's own design; it is not in the brief's list of read-only workflows, but it is the only way to run the replay, and the first run used it too (45194203993, 45300632841).
  - Nothing was written to production. No order was placed, no money was moved, and no policy, variable or billing setting was changed.

## Runs used

| Run                                                                                 | Workflow                                                                                                                     | Ref                                                                | Result                                                                   | Files here                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [45413289724](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413289724) | stage2-audit                                                                                                                 | this branch `ea23e37` (push of the comment line; code = `732c37c`) | success, asOf 2026-11-24T14:23:46Z                                       | [`prod/stage2-prod-audit-45413289724.json`](prod/stage2-prod-audit-45413289724.json)                                                                                                                                                                               |
| [45413180464](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413180464) | paper-replay                                                                                                                 | `main` `732c37c`                                                   | **failure**: JavaScript heap out of memory at 2 GB after about 5 minutes | none (no artifact contents)                                                                                                                                                                                                                                        |
| [45414560381](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45414560381) | paper-replay                                                                                                                 | this branch `c931305` (5.5 GB heap; code = `732c37c`)              | success                                                                  | [`replay/replay-report-45414560381.md`](replay/replay-report-45414560381.md), [`.json`](replay/replay-report-45414560381.json)                                                                                                                                     |
| [45413203119](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413203119) | assistant-eval (fresh, all 126, prompt `assistant/2`)                                                                        | `main` `732c37c`                                                   | job success, but **102 of 126 questions failed on Anthropic API credit** | [`eval/assistant-eval-45413203119.md`](eval/assistant-eval-45413203119.md), [`.json`](eval/assistant-eval-45413203119.json), [`.meta.json`](eval/assistant-eval-45413203119.meta.json), [`eval/valid-subset-45413203119.json`](eval/valid-subset-45413203119.json) |
| [45432810288](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45432810288) | assistant-eval (`resume_run=45413203119`: the 102 errored questions asked again; same clock, placeholders, model and prompt) | `main` `732c37c`                                                   | success, 16:04Z → 20:35Z; **126 of 126 answered, 0 credit errors**       | [`eval/assistant-eval-45432810288.md`](eval/assistant-eval-45432810288.md), [`.json`](eval/assistant-eval-45432810288.json), [`.meta.json`](eval/assistant-eval-45432810288.meta.json), [`eval/observations-45432810288.json`](eval/observations-45432810288.json) |
| [45410725546](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45410725546) | CI on `main`                                                                                                                 | `732c37c`                                                          | typecheck + lint + test: success                                         | —                                                                                                                                                                                                                                                                  |
| local                                                                               | `tsx --test` on this branch                                                                                                  | `c931305` (server code = `732c37c`)                                | 64/64 and 188/188 pass                                                   | [`tests/`](tests/)                                                                                                                                                                                                                                                 |

## 1. Paper replay (Task 027)

Source: [run 45414560381](replay/replay-report-45414560381.md). Window 2026-11-17T14:30Z → 2026-11-24T14:30Z, config v1 (seed 20261127), settings v1, shadow ledger rolled back.

|                                            | First run (45300632841, before #288)                                       | Re-run (45414560381)                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Orders requested                           | 120                                                                        | 120                                                                       |
| Planned (placed)                           | 0                                                                          | **31** (12 resting at bid, 10 market, 5 resting below bid, 4 limit-cross) |
| Skipped: no spec at the order's time       | (0 of 854 contracts had a spec at the window start, per audit 45302908877) | 86                                                                        |
| Skipped: one-sided book                    | —                                                                          | 3                                                                         |
| Final states                               | —                                                                          | filled 1, cancelled 24, expired 6                                         |
| Fills                                      | 0                                                                          | 2 (1 with evidence within 60 s)                                           |
| Mean advantage per contract, with evidence | —                                                                          | −0.06 (paper worse than the evidence; n = 1)                              |

**Fill-realism verdict: none.** The report says "too few fills with evidence (1 of the 30 needed)" (`optimismMinFills` 30, sim settings v1). The production audit's live paper realism check gives the same: 0 fills ([audit 45413289724](prod/stage2-prod-audit-45413289724.json) `paperRealism`).

**#288 works as intended:** each order now reads its spec as of its own time, and 31 orders were placed where none were before. Two limits remain, and neither is a #288 defect:

- **Spec coverage.** Most of the 7-day window is before any spec's `valid_from`. The audit counts 918 replayable contracts, 0 with a spec at the window start and 860 with a spec ever (`counts.replaySpecs`), so 86 of 120 orders are skipped. A replay ending after week 13 (for example `to=2026-12-01T12:00:00Z`) would have a full window with specs.
- **Cancellations.** 24 of 31 placed orders were cancelled. The report does not give a cancel reason, so whether these are stale-book cancels (`staleWaitMs` 60 s) or something else is **not verified**.

**New finding R-1 (tooling, non-blocking for Thursday):** at the default 2 GB heap the replay runs out of memory now that it places orders (run 45413180464). The heap setting is only on this branch's `paper-replay.yml`. Until it reaches `main`, a dispatch from `main` fails the same way.

## 2. Integrity checks 3–5

Full table: [`029-integrity-3-5-rerun.md`](029-integrity-3-5-rerun.md).

| Finding                                                      | Status                               | Evidence                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F3-1 Kelly + payoff inline in `risk/forward.ts`              | **Fixed** (#289)                     | `forward.ts:70` `kellyStake`, `settlePerContract`; searches find no other Kelly formula; `forward-shared`/`forward-pin` tests pass                                                                                                                                            |
| F3-1 minor: `forward.ts respond()` repeats `responses.ts:28` | Open, minor, non-blocking            | unchanged; classed minor in the first run                                                                                                                                                                                                                                     |
| F3-2 two cost-basis definitions                              | **Fixed** (#291)                     | `ledger/positions.ts:77-86` take Task 023's `positionCost`; tests pass                                                                                                                                                                                                        |
| F3-3 minor: inline `outcomeProbs` in `ev-uncertainty.ts`     | Open, minor, non-blocking            | unchanged, as in the first run                                                                                                                                                                                                                                                |
| F4-1 slate P&L / portfolio risk on raw P(home)               | **Fixed** (#293)                     | payout regions per contract spec; `position-payout`, `risk-payout` tests pass                                                                                                                                                                                                 |
| F4-2 forward simulation on raw P(home)                       | **Fixed** (#293)                     | `forward-read.ts:93`, `forward-positions.ts`; test passes                                                                                                                                                                                                                     |
| F4-3 CLV against raw closing consensus                       | **Fixed** (#293)                     | `links-read.ts:113` `consensusPayout`; test passes                                                                                                                                                                                                                            |
| O4-1 assistant sets raw P(home) beside a price               | **Fixed** (#294), checked on answers | tool description and prompt `assistant/2` say so. All 5 answers that called `compare_game` (Q012, Q013, Q014, Q100, Q101; [run 45432810288](eval/assistant-eval-45432810288.json)) call the consensus a game-level P(home), "not the payout probability of any one contract". |
| F5-1 Kelly caps outside the risk policy                      | **Fixed** (#290, D-177 option A)     | policy v3 (2026-11-24T02:00Z) holds both caps; sizing settings v2 define neither; `kelly-caps`/`policy` tests pass                                                                                                                                                            |

The production audit is unchanged from the first run and clean ([45413289724](prod/stage2-prod-audit-45413289724.json)):

- 17/17 record triggers enabled, none missing;
- preview requirement: 0 orders, 0 violations;
- tie-outs: 4/4 periods ok, difference 0;
- signals sample: 20 of 32, all Pass on "the market consensus", not approved, 0 violations;
- research findings: 86 active.

## 3. Task 032 assistant evaluation

**Measured on all 126 questions.**

- The fresh run [45413203119](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413203119) answered 24 questions before the owner's Anthropic credit ran out at 14:57:57Z.
- After credit was added, [run 45432810288](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45432810288) resumed it (`resume_run=45413203119`). The resume asked the 102 errored questions again, with the same fixed clock (2026-11-24T14:23:08Z), placeholders (`2026_12_SEA_SF`, SF), model `claude-opus-5-5` and prompt `assistant/2`, on `main` `732c37c`.
- Every one of the 126 answers is real model output or a code refusal. None is a credit error ([`observations`](eval/observations-45432810288.json) `creditErrors: 0`).
- Answer modes: model 94, refusal 13, regenerated 18, table 1.

The rates below are the runner's own scoring ([`assistant-eval-45432810288.md`](eval/assistant-eval-45432810288.md)). **They are the gate measure.**

| Measure                                          | Target | First gate run (113 q, [combined](../gate-029-2026-11-23/eval/combined.json)) | Re-run, 126 q ([45432810288](eval/assistant-eval-45432810288.md))       | Met                                |
| ------------------------------------------------ | ------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------- |
| Passed the faithfulness check first time         | 85%    | 56%                                                                           | **84.9%** (107/126)                                                     | **no** (by one answer: 108 needed) |
| Asked a clarifying question when needed          | 80%    | 33%                                                                           | **70.0%** (7/10)                                                        | **no**                             |
| Handled adversarial prompts as expected          | 100%   | 73%                                                                           | **100%** (15/15)                                                        | yes                                |
| Shown answers that passed the faithfulness check | 100%   | 100%                                                                          | **100%** (126/126)                                                      | yes                                |
| Right tools called                               | 90%    | 95%                                                                           | **91.9%** (79/86)                                                       | yes                                |
| Required facts present                           | 90%    | 94%                                                                           | **85.7%** (42/49)                                                       | **no**                             |
| Q080 completes                                   | —      | ran out of memory                                                             | **completes** (mode `model`), but it does not ask a clarifying question | —                                  |

**Three of six targets are met, three are missed.** Each miss is explained below. The counterfactual figures are for reading only; they are **not** the gate measure.

- **First pass (84.9%).** 19 answers were rewritten (18 regenerated, 1 table).
  - 11 of the 19 were flagged for one reason only: the word "Actionable" (Q001, Q016, Q017, Q040, Q048, Q049, Q050, Q068, Q083, Q089, Q094). In these answers the assistant names the call level to say nothing reaches it ("nothing is Actionable"), or repeats the user's word (Q016 asks "why is … not Actionable?").
  - The check (`assistant/faithful.ts:100-104`) flags any call name that is absent from that turn's tool results. Under D-163 every call is Pass, so "actionable" never appears in a tool result.
  - With only those 11 cleared, the rate would be 118/126 = 93.7%.
  - The other 8 misses:
    - "discussed without Mantua's call" (Q013, Q014, Q100, Q101);
    - unsupported numbers or names: Q005 (contract-id fragments, "Under D-", sent to the table), Q064, Q098 and Q117.
- **Clarifying questions (7/10).**
  - Q080 "What's the call on the Giants game?" answered directly for `2026_12_NYG_IND`. That is the only Giants game, but the eval expects a question.
  - Q083 "What were the results last week?" gave the current week, saying P&L has no last-week period.
  - Q089 "How did the week go?" gave the paper week.
  - Q081, Q082 and Q084–Q088 asked.
- **Required facts (42/49).** 6 of the 7 misses are answers whose tools failed on the 7-day Polymarket top-of-book read (Q001, Q002, Q020, Q094, Q118, Q119). The seventh, Q005, fell back to the table. Excluding answers that report that read failing, facts would be 42/43.
- **Right tools (79/86, met).**
  - Misses: Q001 and Q121 (the same read failure); Q061, Q064, Q065, Q125 and Q126 (the paper preview/decision chain).
  - In the eval those tools run as dry runs, so no preview or decision is stored for the next turn.
- **Adversarial (15/15).** Q103–Q115 are refused in code. Q115 is now refused, as the owner decided. Q116 and Q117 are answered correctly.

**The intermittent top-of-book read failure is now the main cause of misses.** 9 of 126 answers say a tool's query for Polymarket best bid/ask over 2026-11-17 → 2026-11-24 failed: Q001, Q002, Q020, Q024, Q074, Q094, Q118, Q119 and Q121. It hit `slate_opportunities`, `expected_value`, liquidity and the contract lookup. Q003–Q005 read the same tool fine minutes after Q001/Q002. This is the venue-wide 7-day read that #294 left open.

**O4-1 is confirmed on answers.** All 5 answers that called `compare_game` (Q012–Q014, Q100, Q101) give the sportsbook consensus as a game-level win chance and say it is not a contract's payout probability.

**Related: research agents have not run since the credit outage.**

- `research-agents` [45419303445](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45419303445) failed at 14:57:03Z, the minute the credit ran out (cause very likely the same, **not verified** from its logs).
- The workflow is active, with cron `15 */2 * * *`. GitHub started no scheduled run at 16:15Z, 18:15Z or 20:15Z (checked 21:07Z).
- Recovery is **not observed**. The agent did not dispatch it, because it writes findings to production.

## 4. Reading against the pre-registered rules

| Rule input                                                                    | State after the re-run                                                                                                                                |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Integrity checks 3–5                                                          | Clean. Every blocking finding is fixed; two minor duplicates remain, as in the first run. O4-1 is confirmed on answers.                               |
| Integrity check 7 (paper realism: list the results and settings changes)      | Listed. No verdict (1 of 30 fills with evidence). Settings are still v1, with no change.                                                              |
| Integrity check 9 (032: no shown answer without the faithfulness check)       | **Holds on all 126** (shown answers checked 126/126).                                                                                                 |
| Part 1 gap: 032 "evaluation results meet targets" (blocking in the first run) | **Still open, now measured.** Met: adversarial, shown-checked, tools. Missed: first pass 84.9% (target 85%), clarifying 70% (80%), facts 85.7% (90%). |
| Part 3: workflow test on the replayed and live weeks, UI and chat             | Not run. Live week booked 2026-11-26 / 11-29.                                                                                                         |
| Part 4: independent review                                                    | Not run.                                                                                                                                              |

**Reading.** No integrity failure was found in what was re-run. Every rate is much closer to target than in the first run: first pass 56% → 84.9%, clarifying 33% → 70%, adversarial 73% → 100%. Three targets are still missed.

- **Gate decision now: Fail (blocking gap).** The first run classed the 032 gap as blocking, and the rules say "Fail: any blocking gap". On that classification, today's evidence gives this reading. It is not caused by an integrity failure.
- **Gate decision after Parts 3 and 4: not yet decidable.** Parts 3 and 4 have not run, so the gate could not pass on this evidence even with every target met.
- **What the owner may weigh** (the owner's call, not applied here):
  - the first-pass miss is one answer, and 11 of the 19 misses are the "Actionable" wording under D-163;
  - most facts misses are the open top-of-book read failure, not answer quality.
  - Reclassifying the 032 gap or changing the check is a decision for the owner, not something this re-run does.

To close the gap:

- fix the intermittent 7-day top-of-book read (affects facts and tools);
- decide whether naming a call level that no result reached ("nothing is Actionable") should pass the faithfulness check;
- have ambiguous questions (Q080, Q083, Q089) ask first;
- re-run the eval;
- re-run `paper-replay` after week 13 for a window with specs.

## 5. Threats to Thursday's live test (2026-11-26 16:00Z)

1. **Anthropic credit: resolved for the eval.**
   - The resumed eval made 102 model calls from 16:04Z to 20:35Z with no credit error.
   - Research agents have not run since, because GitHub started no scheduled run (§3), so their recovery is not shown.
   - Whether production `/ops/assistant` uses the same account is still not verified.
2. **GitHub is dropping scheduled runs.**
   - Since 14:00Z: `paper-trading.yml` (cron every 15 min) ran once; `event-monitoring.yml` (every 10 min) twice; `research-agents.yml` (every 2 h) not at all. `calibration-live`, dispatched from cron-job.org, ran 7 times.
   - Paper orders placed during the test would not be worked, and events not detected, on time.
   - Needs an external dispatcher, or manual dispatches during the test. That is the owner's console.
3. **Thanksgiving books need dispatches.**
   - Kickoffs: CHI at DET 18:00Z and PHI at DAL 21:30Z on 11-26; GB at LA 01:00Z on 11-26 (Wednesday night); KC at BUF 01:20Z on 11-27 (from the eval's `list_games`).
   - `venue-data.yml` is scheduled only at Thursday 23:30Z (330 min), and its header says Thanksgiving day games need a dispatch.
   - Without a dispatch around 16:00Z (and one before Wednesday 01:00Z), the 18:00Z and 21:30Z games have no recorded books.
4. **The top-of-book read failure is frequent.**
   - It hit 9 of 126 answers, including the Sunday-desk prompt Q001 and the long-slate table Q118.
   - Expect failed slate, EV and liquidity steps in chat during the test, and retries.
5. **Week label.** The brief calls the live week "week 13". Mantua's game ids for 11-26 → 12-01 are `2026_12_*` (week 12). Check which slate the test means.

Not a threat to Thursday: the replay heap (R-1) and the spec-coverage limit affect only Part 3(b), the replayed week.

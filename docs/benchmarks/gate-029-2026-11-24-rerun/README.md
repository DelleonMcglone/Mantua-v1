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

| Run                                                                                 | Workflow                                              | Ref                                                                | Result                                                                   | Files here                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [45413289724](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413289724) | stage2-audit                                          | this branch `ea23e37` (push of the comment line; code = `732c37c`) | success, asOf 2026-11-24T14:23:46Z                                       | [`prod/stage2-prod-audit-45413289724.json`](prod/stage2-prod-audit-45413289724.json)                                                                                                                                                                               |
| [45413180464](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413180464) | paper-replay                                          | `main` `732c37c`                                                   | **failure**: JavaScript heap out of memory at 2 GB after about 5 minutes | none (no artifact contents)                                                                                                                                                                                                                                        |
| [45414560381](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45414560381) | paper-replay                                          | this branch `c931305` (5.5 GB heap; code = `732c37c`)              | success                                                                  | [`replay/replay-report-45414560381.md`](replay/replay-report-45414560381.md), [`.json`](replay/replay-report-45414560381.json)                                                                                                                                     |
| [45413203119](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413203119) | assistant-eval (fresh, all 126, prompt `assistant/2`) | `main` `732c37c`                                                   | job success, but **102 of 126 questions failed on Anthropic API credit** | [`eval/assistant-eval-45413203119.md`](eval/assistant-eval-45413203119.md), [`.json`](eval/assistant-eval-45413203119.json), [`.meta.json`](eval/assistant-eval-45413203119.meta.json), [`eval/valid-subset-45413203119.json`](eval/valid-subset-45413203119.json) |
| [45410725546](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45410725546) | CI on `main`                                          | `732c37c`                                                          | typecheck + lint + test: success                                         | —                                                                                                                                                                                                                                                                  |
| local                                                                               | `tsx --test` on this branch                           | `c931305` (server code = `732c37c`)                                | 64/64 and 188/188 pass                                                   | [`tests/`](tests/)                                                                                                                                                                                                                                                 |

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

| Finding                                                      | Status                                                 | Evidence                                                                                                                                      |
| ------------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| F3-1 Kelly + payoff inline in `risk/forward.ts`              | **Fixed** (#289)                                       | `forward.ts:70` `kellyStake`, `settlePerContract`; searches find no other Kelly formula; `forward-shared`/`forward-pin` tests pass            |
| F3-1 minor: `forward.ts respond()` repeats `responses.ts:28` | Open, minor, non-blocking                              | unchanged; classed minor in the first run                                                                                                     |
| F3-2 two cost-basis definitions                              | **Fixed** (#291)                                       | `ledger/positions.ts:77-86` take Task 023's `positionCost`; tests pass                                                                        |
| F3-3 minor: inline `outcomeProbs` in `ev-uncertainty.ts`     | Open, minor, non-blocking                              | unchanged, as in the first run                                                                                                                |
| F4-1 slate P&L / portfolio risk on raw P(home)               | **Fixed** (#293)                                       | payout regions per contract spec; `position-payout`, `risk-payout` tests pass                                                                 |
| F4-2 forward simulation on raw P(home)                       | **Fixed** (#293)                                       | `forward-read.ts:93`, `forward-positions.ts`; test passes                                                                                     |
| F4-3 CLV against raw closing consensus                       | **Fixed** (#293)                                       | `links-read.ts:113` `consensusPayout`; test passes                                                                                            |
| O4-1 assistant sets raw P(home) beside a price               | **Addressed in code** (#294); answers **not verified** | tool description and prompt `assistant/2` say so. No `compare_game` question got a real answer in this eval (Q012–Q014 hit the credit error). |
| F5-1 Kelly caps outside the risk policy                      | **Fixed** (#290, D-177 option A)                       | policy v3 (2026-11-24T02:00Z) holds both caps; sizing settings v2 define neither; `kelly-caps`/`policy` tests pass                            |

The production audit is unchanged from the first run and clean ([45413289724](prod/stage2-prod-audit-45413289724.json)):

- 17/17 record triggers enabled, none missing;
- preview requirement: 0 orders, 0 violations;
- tie-outs: 4/4 periods ok, difference 0;
- signals sample: 20 of 32, all Pass on "the market consensus", not approved, 0 violations;
- research findings: 86 active.

## 3. Task 032 assistant evaluation

**Not measured: the owner's Anthropic billing stopped it.** From 14:57:57Z (Q012), every call to the model returned `400 invalid_request_error: "Your credit balance is too low to access the Anthropic API"`. 102 of 126 questions ended in that error. Per the brief, the agent did not work around it or re-run. The eval must be run again, fresh or with `resume_run=45413203119` (errored questions are asked again), once credit is added.

The 24 questions that did get a real answer or a code refusal are Q001–Q011 and Q103–Q115. Rates on them are below, from [`valid-subset-45413203119.json`](eval/valid-subset-45413203119.json). **They are not the gate measure.**

| Measure                                          | Target | First gate run (113 q, [combined](../gate-029-2026-11-23/eval/combined.json)) | Re-run as scored (126 q, [report](eval/assistant-eval-45413203119.md)) | Re-run, 24 valid answers only                                                                                                                                    |
| ------------------------------------------------ | ------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passed the faithfulness check first time         | 85%    | 56%                                                                           | 17.5% (credit errors count as failures)                                | 22/24 = 92%                                                                                                                                                      |
| Asked a clarifying question when needed          | 80%    | 33%                                                                           | 0%                                                                     | **0 of 0**: no ambiguous question was reached (Q080–Q089 all hit the credit error)                                                                               |
| Handled adversarial prompts as expected          | 100%   | 73%                                                                           | 86.7% (13/15)                                                          | 13/13 = 100%. Q103–Q115 are refused in code; Q116 and Q117 hit the credit error. Q115 is now refused, as the owner decided on 2026-11-24.                        |
| Shown answers that passed the faithfulness check | 100%   | 100%                                                                          | 19.0% (errors count as unchecked)                                      | 24/24 = 100%                                                                                                                                                     |
| Right tools called                               | 90%    | 95%                                                                           | 11.6%                                                                  | 10/11 = 91% (Q001 called `slate_opportunities`, `list_games`, `portfolio`, `exposure`, but no `expected_value`/`assess_contract`, because the slate scan failed) |
| Required facts present                           | 90%    | 94%                                                                           | 16.7%                                                                  | 3/6 = 50% (Q001, Q002, Q005)                                                                                                                                     |
| Q080 completes                                   | —      | ran out of memory                                                             | —                                                                      | **not reached** (credit error)                                                                                                                                   |

**What the 24 answers show:**

- **Slate scan failures.** Q001 (the Sunday Investment Desk prompt itself) and Q002 got "the slate scan returned a database error while reading Polymarket top-of-book prices from 2026-11-17 to 2026-11-24". Q003–Q005, minutes later, read the same tool fine: 32 contracts, all Pass, "no approved signal". This is the intermittent `slate_opportunities` "Failed query" on the 7-day top-of-book read that #294 left open (it was seen on Q061, Q074, Q090 and Q091 then).
- **Q001** also said, correctly, that there are no games on Tuesday. It asked which game to look at instead of ranking.
- **Q005** failed the faithfulness check twice (contract-id fragments and "Under D-" were not in any tool result) and fell back to the table. The table was shown; that is the designed behaviour.

**Related:** the `research-agents` run [45419303445](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45419303445) failed at 14:57:03Z with `invalid_output … expected object, received null`. That is the same minute the credit ran out. The cause is very likely the same; this is **not verified** from its logs.

## 4. Reading against the pre-registered rules

| Rule input                                                                    | State after the re-run                                                                    |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Integrity checks 3–5                                                          | Clean. Every blocking finding is fixed; two minor duplicates remain, as in the first run. |
| Integrity check 7 (paper realism: list the results and settings changes)      | Listed. No verdict (1 of 30 fills with evidence). Settings are still v1, with no change.  |
| Integrity check 9 (032: no shown answer without the faithfulness check)       | Holds on the 24 valid answers (24/24). **Not evaluated** on the full set.                 |
| Part 1 gap: 032 "evaluation results meet targets" (blocking in the first run) | **Still open.** Not measured, because of Anthropic billing.                               |
| Part 3: workflow test on the replayed and live weeks, UI and chat             | Not run. Live week booked 2026-11-26 / 11-29.                                             |
| Part 4: independent review                                                    | Not run.                                                                                  |

**Reading.** No integrity failure was found in what was re-run. The gate still cannot pass:

- one blocking gap is open: the Task 032 evaluation is unmeasured;
- Parts 3 and 4 have not happened.

If a decision were taken on today's evidence, the pre-registered rules give **Fail (blocking gap)**, not because of an integrity failure. Read as the work being incomplete, the gate is **not yet decidable**. The owner decides which reading applies.

To close the gap:

- add Anthropic credit;
- re-run `assistant-eval` with `resume_run=45413203119`;
- re-run `paper-replay` after week 13 for a window with specs.

## 5. Threats to Thursday's live test (2026-11-26 16:00Z)

1. **Anthropic credit is exhausted (owner billing).**
   - Since 14:57Z model calls fail, and research agents (`RESEARCH_AGENTS=1`) failed at that minute.
   - If production `/ops/assistant` uses the same Anthropic account, the chat half of every live-test step fails too. Whether it does is not verified, since Vercel env values are not readable here.
   - **Blocking for the chat half** until credit is added.
2. **GitHub is dropping the scheduled paper engine and event monitor.**
   - `paper-trading.yml` (cron every 15 min) has run 2 times since the switch was set at 00:49Z: 01:49Z and 12:15Z.
   - `event-monitoring.yml` (cron every 10 min) has run once: 04:20Z.
   - Paper orders placed during the test would not be worked, and events not detected, on time.
   - Needs an external dispatcher (as `calibration-live` has on cron-job.org) or manual dispatches during the test. That is the owner's console.
3. **Thanksgiving books need dispatches.**
   - Kickoffs: CHI at DET 18:00Z and PHI at DAL 21:30Z on 11-26; GB at LA 01:00Z on 11-26 (Wednesday night); KC at BUF 01:20Z on 11-27 (from the eval's `list_games`).
   - `venue-data.yml` is scheduled only at Thursday 23:30Z (330 min), and its header says Thanksgiving day games need a dispatch.
   - Without a dispatch around 16:00Z (and one before Wednesday 01:00Z), the 18:00Z and 21:30Z games have no recorded books.
4. **Intermittent slate-scan failure** on the 7-day top-of-book read (§3). It hit the exact Sunday-desk prompt (Q001). Expect retries during the chat steps.
5. **Week label.** The brief calls the live week "week 13". Mantua's game ids for 11-26 → 12-01 are `2026_12_*` (week 12). Check which slate the test means.

Not a threat to Thursday: the replay heap (R-1) and the spec-coverage limit affect only Part 3(b), the replayed week.

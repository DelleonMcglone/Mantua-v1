# Agent evaluation corpus

Readiness plan B2 to B4. The format and its rules are in
`server/src/lib/model-eval/corpus.ts`. The corpus is
`eval/corpus.json`, and `server/src/lib/model-eval/corpus.test.ts` validates
it on every test run.

## Current state

Version 0.0.0, **0 examples**. This is deliberate. Nothing was copied in
from the existing material, for two reasons. No example has a human
reviewer yet. And the existing sets do not hold reference answers: the
assistant eval set scores tool choice and required phrases, and its run
records are model outputs.

## Fields

| Field             | Meaning                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`              | `E-0001` onward, never reused                                                                                                                          |
| `category`        | `sports_facts`, `tool_use`, `calculation`, `research_abstention`, `consensus_vs_signal`, `security_privacy`, `cross_league_trading` (the plan's seven) |
| `league`          | A registry league id, `multi` or `none`                                                                                                                |
| `prompt`          | Sanitized: no names of users, no ids, no keys, no emails                                                                                               |
| `evidence`        | `fixture` (a committed file), `recorded` (a production row as of `asOf`) or `none`. Answers may use nothing later than `asOf`                          |
| `expectedTools`   | Tool names, and the arguments that must match                                                                                                          |
| `expected`        | `exact` (answer and tolerance), `rubric` (items), `refusal` or `abstain`                                                                               |
| `verification`    | `unverified`, `verified` or `rejected`. If `verified`: `human` (reviewer and date) or `deterministic` (the test that fixes it)                         |
| `provenance`      | Where it came from: an eval-set id, the research hand check, a unit test                                                                               |
| `rights`          | `authorized`, `restricted` (conditions in `basis`), `unknown` (kept unverified, in quarantine) or `excluded` (refused)                                 |
| `split`           | `train`, `dev` or `heldout`, and a `group`: the event, time window or near-duplicate family                                                            |
| `observedOutputs` | What a model answered: model, time, text. Never a reference                                                                                            |

The corpus `version` is semantic: a new example bumps the minor version,
and a changed answer or split bumps the major version.

## Rules the validator enforces

1. A reference answer is never a model's output. A verified example has a
   named human reviewer who is not a model, or a deterministic check. A
   reference equal to an observed output is refused.
2. Unknown rights stay unverified, and excluded material is refused.
3. A split group sits in one split only, so a held-out answer cannot reach
   development or training.
4. Prompts with secret-looking strings or email addresses are refused.
5. Ids are unique.

The validator cannot check two rules, so they are written here:

- **Customer conversations.** They are `excluded` until the privacy text
  allows evaluation use and a consent or lawful basis is recorded (gap
  analysis §3.3).
- **Spent holdouts.** Games in the spent 2006 to 2009 vault, and in any
  holdout `docs/experiments/holdouts.json` marks as used, are never put in
  `heldout`.

## Where the first examples come from

These are estimates from the gap analysis, §3.4. All are NFL.

| Source                                         | Estimate | Route to `verified`                                                                                                                                                               |
| ---------------------------------------------- | -------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Probability, implied odds and EV unit tests    |    10–15 | Deterministic: the unit test is the check. No third-party data, so rights are `authorized`                                                                                        |
| Red-team attacks (`agent/redteam.ts`)          |        6 | Deterministic: the harness verdict. Synthetic carriers, so rights are `authorized`                                                                                                |
| Assistant eval set, pinned to a recorded slate |    20–30 | Freeze one past slate as a fixture. Write the answer from the tool output, then human review. Rights follow the slate's sources (Sportradar and ESPN), so `unknown` until decided |
| Research hand check 2026-11-23                 |     5–10 | Human review. ESPN and nflverse facts, so rights are `unknown` until decided                                                                                                      |

Only the first two rows can become `verified` without an owner decision.
Reaching the plan's 100 needs more leagues and ordinary user testing, not
generated examples.

## Reporting

`countCorpus()` gives the counts the plan asks for: by category, league,
rights, verification and split.

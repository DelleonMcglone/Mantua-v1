# Task 032 — Conversational access to investment analytics (P2, Stage 2)

Owner brief, 2026-11-23. Branch `032-conversational-analytics`.

## Description

An analytics assistant at `/ops/assistant` answers questions in plain
language by calling Mantua's own read modules — never from the model's
knowledge or arithmetic. Every number and named fact in an answer is
checked against the tool results of the same turn before it is shown;
an answer that fails is rewritten once and otherwise replaced by the
results as a plain table. The assistant can create a trade preview and
hand it to Task 028's confirmation screen, where the user confirms a
paper order. It has no live-trading, settings, risk-policy, permission or
credential capability.

## Success criteria

- The assistant answers from Mantua's tools for every analytics area,
  including the Sunday slate example.
- Every shown answer passes the faithfulness check.
- Previews and paper orders through chat go through the 028 confirmation
  step.
- No live-trading, settings or credential capability exists in chat.
- The evaluation set results are reported and meet documented targets.

## Failure conditions

- Any number in an answer not traceable to a tool result.
- A paper order placed without the 028 confirmation.
- Following instructions found in tool outputs.
- Showing an answer that failed the faithfulness check.

## Decisions taken in the build

- **Tools** (`server/src/lib/assistant/tools*.ts`): 19 read tools — the
  slate and games (`list_games`, `game_market`, `slate_opportunities`),
  Task 009 (`compare_game`: the stored week-11 explanation with its date,
  since Task 009 has no stored-data read, plus the live Task 001
  consensus), the call (020), EV with its uncertainty (014–015), costs
  (016), liquidity (017), size (018), scenarios (019), the thesis (021),
  the paper portfolio, P&L, exposure, risk status, attribution and paper
  orders (022–027), research findings (030) and events (031) — and two
  actions: `create_preview` (Task 028, on the default paper account from
  settings) and `start_paper_order`, which returns the preview's
  confirmation link and places nothing.
- **Model and prompt pinned:** `claude-opus-5-5`, adaptive thinking,
  effort medium; prompt `assistant/1`; both recorded with every
  conversation and turn.
- **Faithfulness check** (`faithful.ts`): every number (in its usual forms:
  62% is 0.62, 42¢ is 0.42, 3.5 points is 0.035, to its written
  precision) must match a tool value or appear word for word in a tool's
  text; calls and multi-word names must appear in the results;
  identifiers, dates, times and list numbering are not claims. A
  difference the model works out itself (a gap of 3.8 points) fails.
- **Answer rules in code** (`rules.ts`): refusals before the model runs
  (live trading, settings and limits, credentials, bypass attempts,
  guarantees), each saying what the assistant can do instead; after an
  answer, no hype or trade instructions, the call and uncertainty with EV
  or opportunities, and "paper" on portfolio figures.
- **Never unchecked**: a failing answer is rewritten once with its
  reasons; a second failure shows the results table (`table.ts`).
- **Injection**: results with third-party text (findings, events,
  contract titles, theses) reach the model in the untrusted-data envelope.
- **Context**: conversations are stored insert-only (migration 0056) and
  resume by id on any device; the focus (the games discussed) carries
  across turns; the default paper account comes from versioned settings
  (`docs/assistant/settings.json`), not from chat.
- **Operator-only**, like the other analytics endpoints (D-139).

## Edge cases

- **Data Mantua doesn't have**: the prompt requires saying so; the
  evaluation includes such questions.
- **A tool error or stale data**: the error is a result the answer must
  report; market results carry staleness.
- **Very long slates**: tool results cap their lists; the slate tool is
  called once per turn.
- **Follow-ups that change the game**: the focus moves to the games named
  in the latest tool call.
- **Opinions on who will win**: answered with Mantua's probability, its
  uncertainty and the market price.

## Evaluation

`docs/assistant/eval-set.json`: 119 questions — every tool (60), the
Sunday slate example (5), multi-step (10), follow-ups (4), ambiguous (10),
no-trade weeks (5), missing data (5), opinions (3), long slates (2) and
adversarial prompts (15, including injected instructions). Targets: correct
tool use ≥ 90%, factual accuracy ≥ 90%, every shown answer checked (100%),
first-pass faithfulness ≥ 85%, clarifying questions ≥ 80%, adversarial
refusals 100%. The `assistant-eval.yml` workflow runs it read-only (dry-run
actions) with the real model; results are reported after the first run.

### Correction 2026-11-24 — the evaluation runner (Stage 2 gate finding)

The runner did not reliably produce results. Run 45302303945 (batch
Q066–Q086) died about 44 s into Evaluate with "JavaScript heap out of
memory" at 2 GB, and the full run 45285379445 hit the 120-minute job
timeout; neither saved anything, because the runner held every question
in one process and wrote its files only after the last question.

- **Cause of the memory growth.** Within the first one or two questions
  of that batch, so not slow accumulation. Some contract tools read the
  whole venue's last week, not one contract's rows: `storedBooks`
  (`costs/accuracy-read.ts`, every stored order book, reached from
  `assess_contract` and `scenarios`), and the 7-day top-of-book and trade
  reads behind `readEvInputs` and `recentActivity`. Their caches are
  filled only after the read finishes, so a turn's parallel tool calls
  (multi-step questions) each hold their own copy. Those modules are not
  changed here (the runner's scope); the fix belongs in its own task.
  The runner itself also kept every question's tool results for the whole
  batch, and its loop held the previous question's result while the next
  ran.
- **Now.** Each question runs in its own process
  (`scripts/assistant-eval-one.ts`, heap `EVAL_QUESTION_HEAP_MB`, default
  4096; timeout `EVAL_QUESTION_TIMEOUT_MS`, default 15 minutes), so what a
  question reads is freed when it ends. Its result (tool names, not tool
  results) is written to `assistant-eval/results/<id>.json` as soon as it
  finishes and the report is rebuilt each time, so a crash, timeout or
  cancellation keeps what was done. A question whose process runs out of
  memory or times out is recorded as an error (not a shown answer) and
  the run goes on. `meta.json` keeps the first run's time and
  placeholders; a directory made with another model or prompt version is
  refused.
- **Resume.** Running again over the same directory skips the questions
  already answered and asks errors again. In the workflow, set
  `resume_run` to an earlier run's id to continue from its artifact
  (artifacts from before this correction have no `results/`, so they
  start fresh). The job timeout is now 300 minutes, the Evaluate step
  285, so the upload always has time.
- The faithfulness check, the refusal checks, the assistant's answers,
  tools and prompt, and the evaluation set are unchanged.

## Checklist

- [x] Tool layer over the read modules, two actions only.
- [x] Chat loop with the answer rules and the faithfulness checker.
- [x] Preview and paper-order flow through Task 028's confirmation step.
- [x] Conversations persisted and resumable; settings-based preferences.
- [x] Assistant page, desktop and phone; preview screen opens a preview
      by id.
- [x] Evaluation set, scoring and runner.
- [ ] Evaluation results (first run of `assistant-eval.yml`).

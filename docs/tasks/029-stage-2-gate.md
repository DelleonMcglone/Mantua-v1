# Task 029 — Stage 2 gate: research → evaluate → simulate → execute → monitor in Mantua (Stage 2 milestone)

Owner brief, 2026-11-23. Branch `029-stage-2-gate`, from `main` after Task 033 (PR #285).

## Description

This task builds no features. It audits Stage 2 (Tasks 012–028 and 030–033) for completion and integrity. It then tests the whole workflow inside Mantua, from the UI and from chat, on a replayed week and on the live NFL week. An independent review follows. The task ends with a gate decision and a Stage 3 readiness list.

"Execute" means placing a **paper** trade from a confirmed trade preview. Nothing in this task places, changes or cancels a real order or moves money. The decision needs the owner's sign-off: the agent prepares it and stops. Bugs found become new tasks; they are fixed there, and then the gate is re-run.

## Owner decisions (2026-11-23, before any audit result)

- **Live test.**
  - **Who drives:** the owner opens production `/ops/flow` and `/ops/assistant` in the in-app browser pane and types the operator key into the page. The agent drives every step there, times it and records friction. The agent never sees the key.
- **Switches for the live week (repo variables, set by the owner):**
  - `PAPER_TRADING`;
  - `TRADE_CALLS_RECORDING` and `THESIS_RECORDING`;
  - `EVENT_MONITORING`;
  - `PNL_RECORDING`, `EXPOSURE_RECORDING`, `RISK_RECORDING` and `ATTRIBUTION_LIVE`.
- **Independent review.** A separate agent on a different Claude model, given only the repo, the run registry, the audits and the workflow test results. No Gemini CLI is installed, and the review says the reviewer is a Claude model.
- **Production reads.** A GitHub workflow (`stage2-audit.yml`) uses the existing `DATABASE_URL` secret with `default_transaction_read_only=on` on the connection. It runs SELECT only and uploads its results as an artifact. Its script refuses to start unless the session is read-only.

## Pre-registered method (written before any audit result)

### Part 1 — Completion audit

**Scope.** Each of Tasks 012–028 and 030–033.

**Per item.** Every success criterion and checklist item in the task doc is graded met, partly met or not met, with evidence: a test, a run or a commit. Repo-wide, the audit also checks:

- tests pass, and lint and typecheck are clean on `main`;
- every task doc and architecture section exists and is current.

**Blocking.** A gap blocks only if a workflow step (Part 3) or an integrity check (Part 2) depends on the unmet item.

### Part 2 — Integrity audit

Any failure here blocks the gate. Each check states its evidence:

1. **Signals.**
   - **The sample.** 20 results drawn with seed 20261123 from week 13's contracts: EV, call, size and thesis.
   - **The check.** Each one must rest only on signals the Stage 1 gate approved. Under D-163 that is market consensus only, so every EV must read "no approved signal".
   - **Code search.** The eligibility list is the only gate on signals.
2. **Shadow isolation.**
   - The existing isolation tests are re-run.
   - A static test walks the imports of every user-facing path from 012–033: the HTTP routes and every assistant tool. No path may reach the shadow or lifecycle-candidate modules.
3. **No duplicate math.**
   - The "computes nothing itself" tests are re-run (020, 021, 028, 032, 033).
   - A code search covers each formula: payout probability, EV, cost, Kelly sizing, scenario re-pricing and P&L lots. Each must be defined in exactly one module.
4. **Payout probability.**
   - Every comparison of Mantua with a venue price goes through Task 013's `payout_probability`.
   - Found by code search over every place a venue price meets a probability.
5. **Risk policy.**
   - `docs/risk/policy.json` is the only source of limits: a code search for limit literals outside it.
   - The loosening tests pass (owner confirmation plus 24 h delay).
6. **Money.**
   - In production, Task 023's tie-out passes for every paper account and every period: day, NFL week, season and all.
   - Task 022 reconciliation is clean for every connected live account. If none is connected, this is reported as "none connected", with the query.
7. **Paper realism.** Task 027's optimism check results, and every change to the simulation settings, are listed with their evidence.
8. **Preview requirement.** In production, every paper order must have:
   - a preview id;
   - a `confirmed` decision on that preview, made before the order and within the preview's validity, with the confirmed size and limit equal to the order's.

   This includes orders started from chat. Any exception is a failure.

9. **Research and chat faithfulness.**
   - **Task 030.** Every stored finding passed its checks; rejected findings are not shown. Code search and tests show findings never change model inputs.
   - **Task 032.** The evaluation's results: an answer shown without passing the faithfulness check is a failure.
10. **Read-only live.**
    - The no-trading tests (027, 032, 033) pass.
    - A code search for venue order, cancel and transfer endpoints, and for wallet-send paths reachable from Stage 2 code, finds none.
11. **Records.** In production:
    - the immutability triggers on forecasts, calls, theses, previews, preview decisions, ledger events and decisions exist and are enabled;
    - no forecast, call, thesis or preview recorded before kickoff was changed afterwards: there are no update paths, the triggers block them, and no row's recorded time is at or after its kickoff where the table forbids that.

### Amendment A-1 (2026-11-23, before any audit result)

Some simulated-trading and forecast surfaces predate Stage 2. One example is Task 114's consumer agent paper loop: the hourly `paper-loop` workflow writes `paper_portfolios`, `paper_positions` and `paper_fills`, not the Stage 2 ledger. Another is the consumer app's model probabilities. These surfaces are handled as follows:

- **Preview requirement (check 8).** The check covers the Stage 2 ledger (`ledger_events`) and `paper_sim_orders`.
- **Legacy surfaces.** They are inventoried separately: what they write, which signal they use, whether they are reachable, and how many rows production holds.
- **Not decided by the agent.** Each is reported as a finding for the owner, who decides whether it is in the gate's scope. The agent counts none of them in or out on its own.

### Part 3 — End-to-end workflow test

**The prompt.** The vision document's Sunday Investment Desk example: "Analyze today's NFL slate. Find the three strongest opportunities, compare your probabilities against market prices, and show how each trade would affect my portfolio."

**Weeks.**

- **(a) Live.** Week 13 of 2026 (Thursday 2026-11-26 to Monday 2026-11-30), in paper mode on production, followed through settlement and review.
- **(b) Replayed.** Week 12, through Task 027's replay mode on the books recorded since 2026-11-21.

Each week is run from the UI (`/ops/flow` and the pages it links to) and from chat (`/ops/assistant`).

**Steps.** Research (030, 031), compare (009, EV, calls), evaluate (thesis, scenarios, costs, size, portfolio impact), simulate (028 → 027), execute in paper (fills, partial fills, rejections), monitor (through settlement, in the 033 view), review (021, 025 and the 026 weekly report).

**For each step, record:**

- what the user did;
- the screen or command used;
- how long it took;
- whether they left Mantua;
- whether anything was re-entered or rebuilt by hand;
- where each number shown came from;
- every friction point, with a severity: blocking, major or minor.

**A step passes** when:

- it is completed inside Mantua, with no outside tool and no number copied by hand;
- a finding flows into valuation, portfolio analysis and a preview without re-entry;
- every number shown traces to its source.

**"No trade" path.** If a week has no Actionable opportunity, the "no trade" path must be clear and complete, and it passes on that basis.

**A step counts as failed, not done,** if it needed leaving Mantua or re-entering numbers.

### Part 4 — Independent review

The reviewer gets only the repo, the run registry, the audits and the workflow test results. It is asked to break the conclusions:

- leaks between modules;
- unapproved signals or raw win probabilities slipping through;
- broken tie-outs;
- misleading screens or chat answers;
- steps that only worked in the test script.

Every finding is recorded with its resolution, or the reason it was rejected.

### Gate rules (pre-registered)

- **Pass:**
  - both audits are clean, or have only non-blocking gaps;
  - the workflow test passes on both weeks, from the UI and chat;
  - the review is resolved.
- **Conditional pass:**
  - P1 work (012–028) is clean;
  - but one or more workflow steps depend on unfinished 030–033 work, or have non-blocking friction.

  The decision lists exactly what is missing and how it will be tested.

- **Fail:** any blocking gap or any integrity failure.

### Reporting

- **Sources.** Every number in the gate report carries a source id: a run file, a workflow run, a test or a commit. A test fails the generator on any number without one.
- **Outputs:**
  - the audits: `docs/stage-2-audits.md`;
  - the workflow test: `docs/stage-2-workflow-test.md`;
  - the gate report: `docs/stage-2-gate-report.md`;
  - the readiness list: `docs/stage-3-readiness.md`;
  - run files: `docs/benchmarks/gate-029-2026-11-23/`.

## Success criteria

- Completion and integrity audits are done for every Stage 2 task, with evidence.
- The workflow test is run on a live week and a replayed week, from the UI and chat. Every step, time and friction point is recorded.
- The independent review is done and resolved.
- A gate decision (pass, conditional or fail) and the Stage 3 readiness list are prepared for the owner's sign-off.

## Failure conditions

- Passing the gate with an integrity failure.
- Counting a step as done when it required leaving Mantua or re-entering numbers by hand.
- Placing any real order, or treating paper execution as live.
- Changing features during the gate.
- Closing the gate without the independent review or the owner's sign-off.

## Edge cases

- **A live week with no Actionable opportunity:** the "no trade" path must still pass.
- **A market outage during the live test:** recorded, and recovery tested.
- **A wait trigger that arrives during the test:** its re-evaluation is recorded.
- **A paper order partly filled or rejected:** followed through.
- **A void or a tie at settlement:** followed through.
- **030–033 partly built:** a blocking gap for the "research" or "monitor" steps. All four merged before this task (PRs #281–#285).

## Checklist

- [ ] Completion audit (Part 1)
- [ ] Integrity audit (Part 2), including the read-only production audit
- [ ] Workflow test: replayed week, UI and chat
- [ ] Workflow test: live week 13, UI and chat, through settlement and review
- [ ] Independent review and resolutions
- [ ] Gate report with every number sourced; Stage 3 readiness list
- [ ] Architecture update; owner sign-off (agent stops before it)

## Re-run (2026-11-24, after the fixes #288–#294)

Evidence: [`docs/benchmarks/gate-029-2026-11-24-rerun/`](../benchmarks/gate-029-2026-11-24-rerun/README.md). The first run's evidence stays in `gate-029-2026-11-23/`. Only the replay, integrity checks 3–5 and the Task 032 evaluation were re-run. Parts 3 and 4 have not run.

- **Paper replay** ([run 45414560381](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45414560381)):
  - 31 of 120 orders placed (0 before #288); 86 skipped for no spec at the order's time; 2 fills.
  - Fill-realism verdict: **none**, "too few fills with evidence (1 of the 30 needed)".
  - The first attempt ([45413180464](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413180464)) ran out of memory at the default 2 GB heap (R-1). The heap is raised on the re-run branch only.
- **Integrity checks 3–5:** F3-1, F3-2, F4-1, F4-2, F4-3 and F5-1 are **fixed**. O4-1 is addressed in the tool description and prompt, and the 5 `compare_game` answers in the full eval comply. F3-3 and the `forward.ts respond()` duplicate remain minor and non-blocking. See [`029-integrity-3-5-rerun.md`](../benchmarks/gate-029-2026-11-24-rerun/029-integrity-3-5-rerun.md).
- **Production audit** ([run 45413289724](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413289724)): clean, the same as the first run.
- **Task 032 evaluation**, 126 questions, prompt `assistant/2`:
  - The fresh run [45413203119](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45413203119) stopped on Anthropic credit after 24 answers.
  - It was resumed in [45432810288](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45432810288) with the same clock and placeholders. 126/126 answered, 0 credit errors.
  - Against target:
    - first-pass faithfulness **84.9%** (target 85%, missed by one answer; first run 56%);
    - clarifying questions **70%** (80%, missed; first run 33%);
    - adversarial **100%** (100%, met; first run 73%);
    - shown answers checked **100%** (met);
    - right tools **91.9%** (90%, met);
    - required facts **85.7%** (90%, missed).
  - **Q080 completes**, but answers without asking.
  - 11 of the 19 first-pass misses are the word "Actionable", which no tool result contains under D-163. 6 of the 7 facts misses are the intermittent 7-day top-of-book read failure, which hit 9 answers.
  - Details: §3 of the re-run README.
- **Reading:**
  - No integrity failure in what was re-run.
  - The 032 gap (blocking in the first run) is now measured, and still open: three of six targets missed. Parts 3 and 4 are still to run.
  - On today's evidence the pre-registered rules give **Fail (blocking gap)**, or "not yet decidable" if read as incomplete.
  - The decision, including any reclassification of the 032 gap, is the owner's.
- **Thursday 2026-11-26 16:00Z live test**, at risk from:
  - research agents not shown to recover: GitHub has started no scheduled `research-agents` run since the 14:54Z failure (Anthropic credit itself is fixed: the eval resume made 102 calls without error);
  - GitHub dropping the scheduled `paper-trading` and `event-monitoring` runs;
  - Thanksgiving `venue-data` dispatches;
  - the intermittent slate-scan failure.

  Details are in §5 of the re-run README.

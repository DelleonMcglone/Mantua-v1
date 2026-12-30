# Capability integration and activation plan · 2026-12-23 (revision 2)

> **Status 2026-12-24.** This plan is merged (#579). Phase A is complete: A1
> #586, A2 #583, A3 #587, A4 #589, A5 #591, A6 #593, A7 #597, A8 #592, A9 #594.
> Migration 0092 is model usage (A9) and 0093 the simulated order log (A7), the
> reverse of the numbers below. Phase B: B1 #598 and B4 #601 merged, B2 #603
> open, B3 in progress. S1 (SC-2, #582) and S4 (SC-4, #590) are done. Decisions
> 1, 5, 8, 9 and 15 are approved (D-199), and 13 for SC-4 only. No switch is set
> and Phase C is not authorized. The text below is the plan as written on
> 2026-12-23; current state: `docs/ops/status/2026-12-24.md`.

For founder review. **Nothing in this plan is implemented.** It covers the four
modules merged in PR #576 (`server/src/lib/market-intel`, `portfolio-intel`,
`external-exec-sim`, `agent-infra`) and how to make them functional inside
Mantua. The objective is working market intelligence, portfolio intelligence,
simulated execution and agent infrastructure on the pages, tools and workflows
Mantua already has, not indefinite dormancy.

Revision 2 reconciles the first version of this plan with the capability
integration directive of 2026-12-23 and with main at `0d1b31bc`. Once merged
it is the implementation reference for this work.

**What this document authorizes: nothing.** The founder authorized
documentation changes to PR #579 only. Implementation, running a migration, a
security freeze exception, production activation and merging each need their
own authorization (section 13).

Sources: `docs/ops/testing/capability-audit.md`,
`docs/ops/testing/pr-576-review.md` sections 8 to 10,
`docs/security/spending-cap-review-2026-12-23.md`, the directive, and a read of
the routes, tools, gates and pages on main at `0d1b31bc`.

## 1. Status · verified 2026-12-23

| Item                | State                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| Main                | `0d1b31bc`                                                                                        |
| #576                | Merged 2026-12-23 22:49Z. Production deployment recorded for `bb55ccb3`.                          |
| #577, #578          | Merged 2026-12-23. Production deployments recorded.                                               |
| #579 (this plan)    | Open. No automerge label. Branch is two commits behind main (the #580 and #581 merges).           |
| #580 (F-2)          | Merged 2026-12-24 00:27Z. Production deployment `2cfd1d02` recorded, status success.              |
| #581 (spending cap) | Merged 2026-12-24 00:27Z. Production deployment `0d1b31bc` recorded, status success.              |
| Migrations          | 0091 is the latest on main. 0092 is the next free number.                                         |
| The four modules    | Dormant. No file outside the four directories imports any of them.                                |
| Rights gate         | `lib/inference-gate` is not in `scripts/security/review-freeze.paths`.                            |
| Frozen and relevant | `server/src/env.ts`, `server/src/middleware`, `lib/circle`, `lib/custody`, `server/package.json`. |

Verified under Gate 0 (authorized by the founder, 2026-12-23). Evidence:
`docs/ops/testing/pr-576-review.md` section 11.

- Migration 0091 is applied in production: 92 migrations recorded, the newest
  three matching the repository journal. Read in a read-only session.
- #580 and #581 are deployed and production health is ok.
- Local database evidence at `0d1b31bc`: 92 migrations, 103 of 103
  database-backed tests, recovery drill passed, database deleted.
- The data rights inventory is in `docs/ops/testing/capability-audit.md`.

Still not verified: no signed-in production workflow was exercised.
Deployment is not activation.

## 2. What stays fixed

- **Execution stays simulated.** No real venue adapter, credentials, signing or
  network client is added. `external-exec-sim/isolation.test.ts` stays and is
  extended to every new file that imports the module.
- **No production seeding. No Phase 5 enforcement.** The location provider
  stays deny-all and unwired from trading routes. Age attestation, jurisdiction
  restrictions and existing trading controls are not weakened.
- **Forecasting controls.** D-163 stands: no approved signal, so the optimizer
  keeps returning "no action". The kill switch and the market consensus
  baseline stay. No frozen model file is touched
  (`vault/frozen-versions.test.ts`). Section 11 sets the forecast version
  rules.
- **Security freeze.** No path in `scripts/security/review-freeze.paths` is
  edited without a recorded exception. This plan asks for three (decisions 1,
  13 and 14) and assumes none.
- **Rights (D-191).** No source is cleared for model-provider use today, so no
  venue or sportsbook price reaches a model through these modules until the
  registry says otherwise. Ingestion, storage, display and model use are
  separate rights and are checked separately; an unapproved use is denied.
- **Existing surfaces only.** No new page. No second comparison tool, tool
  loop, paper engine or portfolio store. One new endpoint path in the whole
  plan (simulated routing).
- **Paper and real records never mix**, in a view, a calculation or a table.
- **Evidence.** Every pull request ends with independent review, the local
  database evidence of review section 10, and the six CI checks. CI runs no
  database test, so green CI alone is not sufficient.
- **Beta testing and bug fixing continue.** This is a separately approved
  workstream.

## 3. Findings that shape the plan

1. **The rights gate is not frozen.** Register rows F-1 and F-4 call
   `lib/inference-gate` a frozen path. It is not in the freeze list
   (decision 2).
2. **There are two stacks.** The user stack (Compare page, chat paper trades,
   `paper_*` tables) is keyed by user. The operator stack (ledger, previews,
   decisions, `paper_sim_*`) has no user id. Each capability is activated on
   the operator side first and reaches users only through an existing user
   page.
3. **Kalshi is treated two ways.** The rights registry records Kalshi
   commercial use as prohibited and the recorded adapter is blocked, yet the
   live Compare page already shows Kalshi prices from its public API
   (decision 3).
4. **A gate would fail on a name.** The Stage 2 reach test forbids any import
   path from the ops routes to code containing `cancelOrder`. The simulator
   uses that name. It is renamed before anything imports it.
5. **Two things already exist.** The chats already compare venues
   (`mantua_compare_platforms`, `mantua_prediction_market_prices`,
   `compare_game`), and the ops assistant already has its own tool loop. The
   plan upgrades those in place.
6. **F-2 is fixed.** The first version of this plan put it first. PR #580
   closed it; the remaining items in that file are VG-6 to VG-9 (section 9).
7. **The spending cap review postdates the first version.** SC-1 to SC-9 and
   VG-1 to VG-9 are in live trading code, not in the four modules. They are a
   parallel track (section 9).
8. **Three audit findings were in neither the first version nor the review
   register's residual table.** All three are in existing code:
   - **AU-1.** `contract-spec/equivalence.ts` does not compare
     `settlement.noOutcomeHandling`, so two contracts that treat a void or
     abandoned game differently can be called equivalent.
   - **AU-2.** `TradeSimulation.expiresAt` is set but `authorizeExecution`
     does not check it.
   - **AU-3.** After a confirmed action breaks policy, the gate's refusal code
     is `SIMULATION_DRIFT`, which names the wrong cause.
9. **The ops assistant's two action tools are paper only.** `create_preview`
   and `start_paper_order` place nothing; the operator confirms on the preview
   screen. `authorizeExecution` (`agent/execution-gate.ts`) is the Sports
   Agent's live-money gate. The first version said the assistant's action
   tools would be routed through it. That is corrected in section 7.

## 4. Market intelligence

**Outstanding findings**

| Ref    | Finding                                                                                              | Blocks |
| ------ | ---------------------------------------------------------------------------------------------------- | ------ |
| F-4    | `compare_venue_prices` has no entry in the gate's source table; the completeness test would miss it. | B      |
| MKT-03 | No stored-data loader. Kalshi fees ignore the round-up schedule in `costs/fees.ts`.                  | B      |
| AU-1   | Equivalence ignores `noOutcomeHandling`.                                                             | B      |
| MKT-02 | USD and USDC are "not equivalent" until the founder decides (decision 8).                            | C      |
| Note   | `ranked` still lists usable rows when no best price is named.                                        | B      |
| Rights | Every source is unverified or suspended for model use; `the-odds-api` is unverified for display.     | Chat   |

**Remediation (Phase A, pull request A4)**

- A loader over the existing readers `getCrossVenue` and `getExecutablePrice`
  (`venue-data`), and `priceComparison` (`aggregator`) for the user stack. No
  new fetch code.
- Normalize before comparing: contract identity, outcome, settlement rules
  including `noOutcomeHandling` (AU-1), event time, currency, fees and quote
  time. A non-equivalent or stale contract is marked as such and is never
  shown as a price advantage.
- Fix the Kalshi fee round-up in `costs/fees.ts`, or keep Kalshi rows labelled
  "fees not computable" (today's behaviour). Every cost still comes from
  `estimate_costs` (Task 016).
- Empty `ranked` when no best price is named.
- Rename one of the two functions called `compareVenues`.
- Malformed numeric inputs (NaN, infinite, negative, non-number) are refused.

F-4 (`TOOL_SOURCES` entry and the scanned-files list) is in pull request A3.

**Integration**

| Surface       | Change                                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API           | No new endpoint. `GET /api/markets/aggregate` gains, per row: the equivalence verdict, net price after fees, source, freshness and restriction label.    |
| Ops assistant | `compare_game` returns the same fields. No second comparison tool.                                                                                       |
| User chats    | No tool added or re-described. The two existing comparison handlers call the new engine internally. Prices stay out of model context until rights allow. |
| Frontend      | `ComparePage` / `ComparisonTable`: one "same contract?" badge and a net-of-fees figure. No new page.                                                     |

**Dependencies:** decision 3 (Kalshi), decision 8 (USD/USDC), `venue-data`
recordings for the operator stack (the `VENUE_DATA_ENABLED` switch is the
founder's).

**Acceptance tests**

- Equivalent and non-equivalent contracts, including two that differ only in
  no-outcome handling.
- Stale price, missing price, crossed book, a book timestamped after as-of.
- Fee rounding against the venue's schedule.
- A venue or reference without display rights shows no price, time or source,
  on the API and on the page (browser test).
- With any model destination, every row is restricted and the loader is not
  called.
- Malformed numeric inputs refused.
- Compare page parity: `compare.spec.ts` and `compare-parity.spec.ts` pass
  unchanged for all 17 leagues; a new case covers "not the same contract".
- `forecastModelVersion()` is unchanged.

## 5. Portfolio intelligence

**Outstanding findings**

| Ref  | Finding                                                                                        | Blocks |
| ---- | ---------------------------------------------------------------------------------------------- | ------ |
| R2   | Forecast loader, as-of, kickoff and costs are the caller's once a signal is approved (PI-1).   | B      |
| R4   | Caller-supplied correlation models skip the conservative floor and change risk figures (PI-2). | B      |
| R5   | An empty list of risk responses cannot be told apart from "none active" (PI-3).                | B      |
| PI-7 | No adverse assumption is applied to draw positions (stated, not modelled).                     | C      |
| Gate | `gate2/payout-route-check` does not list the new files.                                        | B      |
| Auth | Ops portfolio routes use the cron secret; ops pages send the ops key.                          | B      |

**Remediation (Phase A, pull request A5)**: three database readers, after
which the public entry points accept no caller-supplied forecast, model or
risk state. Every input is read server-side from an authenticated, versioned
source.

- R2: forecasts and kickoff from the serving tables; costs from
  `estimateCostsAt`.
- R4: the stored correlation model (exposure, Task 024) with the floor applied
  to anything else.
- R5: `riskStatusAt`, returning "none active" or "unknown" explicitly; unknown
  refuses.
- Add the files to the payout-route check.
- Auth: `routes/ops-portfolio.ts` uses the existing `requireOpsAuth`. The
  middleware directory is frozen and is imported, not edited.

**Integration**

| Surface       | Change                                                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API           | No new operator endpoint: `POST /api/ops/preview` adds a "portfolio change" section (proposed, current, no action). `GET /api/paper/portfolio` adds a `risk` block in Phase C. |
| Ops assistant | Two read tools: `portfolio_change` (what-if) and `portfolio_joint_risk`. `exposure`, `scenarios` and `size_position` stay as they are.                                         |
| User chats    | None. `mantua_get_paper_portfolio` returns the same `risk` block in Phase C; its name and description do not change.                                                           |
| Frontend      | Operator: a section in `PreviewSections` and `DecisionPanel`. User: a short risk summary in `PaperPortfolioSection`. No new page.                                              |

The optimizer is not given a screen. Under D-163 its only output is "no
action", shown as one line where sizing is already shown. It never produces a
sizing recommendation without an approved signal.

**Dependencies:** an adapter from `paper_positions` to the portfolio view for
Phase C (decision 7); nothing else new.

**Acceptance tests**

- The public entry points reject any caller-supplied forecast, correlation
  model or risk state (import scan plus a runtime test). Tampered inputs are
  rejected.
- Risk state "unknown" refuses; "none active" proceeds. A missing or stale
  input gives an explicit "unavailable", never a number.
- Calculations match deterministic fixtures, including correlated positions.
- The view's parts sum exactly to the ledger (operator) and to the paper
  portfolio (user); mixed paper and real accounts are refused.
- One user cannot read another user's risk block (Phase C).
- With the committed policy and no approved signal: "no action" on every
  input, including the 300 seeded instances.
- Browser: `trade-preview.spec.ts` and `paper-portfolio-tab.spec.ts` extended.

## 6. External execution simulation

**Outstanding findings**

| Ref     | Finding                                                                                                 | Blocks |
| ------- | ------------------------------------------------------------------------------------------------------- | ------ |
| EX-L    | An order whose send timed out and never landed holds its limits for good. No release exists.            | B      |
| EX-R    | A hand-built seed log can share non-intent fields by reference.                                         | B      |
| EXEC-05 | The order log is in memory only. Limits are inputs, not read from the risk policy.                      | B      |
| EXEC-04 | The router applies no contract-equivalence or exposure check.                                           | B      |
| Gate    | `cancelOrder` trips the Stage 2 reach test; assistant tool names may not contain "execute" or "cancel". | B      |
| EXEC-03 | The adapter interface is unchecked against any real venue. **Stays open by design.**                    | Never  |

**Remediation (Phase A, pull requests A6 and A7)**

- A6: rename `cancelOrder` (for example `withdrawOrder`) across the module.
  EX-R: type-check every event kind in `copyEvent`; refuse the log otherwise.
  Limits read through `readPolicy`; `docs/risk/policy.json` is not edited. The
  router refuses a leg whose contract is not "equivalent" (market
  intelligence) or that fails `checkExposure`.
- A7, durability: migration 0092, one append-only table for the simulated
  order log, with the insert-only and TRUNCATE guards of 0086 and 0091. The
  `paper_sim_orders` table does not fit (no idempotency key, no attempt or
  reconcile events) and is left alone. The number is confirmed again when the
  pull request is opened.
- A7, EX-L write-off (decision 5). Requirements:
  - Authorized: operator only, through `requireOpsAuth`; the event names the
    order, the reason and the operator.
  - Idempotent: a second write-off of the same order changes nothing and
    releases nothing.
  - No double release: limits are released once, whether the order ends by
    write-off, cancel, fill or a late landing.
  - No premature release: an order still reported `may_still_land` inside its
    landing window cannot be written off. If it lands after a write-off, the
    fill is recorded, the limits are taken again and a discrepancy is raised.
  - No duplicate fills from a re-sent key.
  - Immutable: the write-off is an event in the append-only log.

**Integration**: the simulator becomes the routing rehearsal for an order that
already has a confirmed preview. It does not replace the paper engine
(Task 027) or chat paper trades (Task 109).

| Surface       | Change                                                                                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API           | One operator endpoint path: `POST /api/ops/preview/:id/routing` runs the router and executor against simulated venues built from the preview's recorded books. `GET` returns the stored run. |
| Ops assistant | One read tool, `routing_rehearsal`, returning the stored run. No action tool.                                                                                                                |
| User chats    | None.                                                                                                                                                                                        |
| Frontend      | A "Simulated routing" panel in `ConfirmStep` and `FlowPreview`, with the word "Simulation" on every figure. No new page. No user surface unless separately approved (decision 19).           |

Simulated fills are **not** posted to the ledger, so paper P&L and exposure are
not double counted (decision 6).

**Dependencies:** market intelligence (equivalence), the risk policy reader,
migration 0092, a confirmed preview.

**Acceptance tests**

- Isolation: no file reachable from the new route imports a network client,
  signer, wallet or credential; the venue is always the simulated one.
- Timeout, duplicate request, late fill, partial fill, cancel, reconcile,
  limit exhaustion and recovery, each against the database log.
- The 600-seed property test and a crash-restart test run against the database
  log, not only the memory log (local database evidence).
- A stuck order is reported on every reconcile, blocks new orders, and is
  released only by a write-off event; the write-off requirements above each
  have a test.
- `gate2/stage2-reach.test.ts` passes with the new route listed.
- Browser: `trade-preview.spec.ts` and `flow.spec.ts` show the panel only after
  confirmation, labelled as a simulation.

## 7. Agent infrastructure

**Outstanding findings**

| Ref   | Finding                                                                                                      | Blocks       |
| ----- | ------------------------------------------------------------------------------------------------------------ | ------------ |
| F-2   | NaN cap or limit in `agent/trade-simulation.ts`. **Fixed by PR #580.**                                       | Closed       |
| F-3   | `assistant/faithful.ts` ignores sign, matches small integers loosely, and has a slow pattern. In production. | B            |
| F-1   | The rights gate attributes results by call id and tool name alone.                                           | B            |
| AI-10 | Tool inputs are unscreened; destination approval is a caller-supplied list.                                  | B            |
| F-5   | A tool can declare itself "own records"; no gate is wired to action tools.                                   | B            |
| AI-4  | The workflow validator misses some phrasings. A pass is not proof.                                           | Stated limit |
| Gap   | No model spend is recorded anywhere, so the budget alert has nothing to read (section 10).                   | B            |
| Gap   | Both user chats stream; the provider interface has not been proven with streaming.                           | C            |

**Remediation (Phase A)**

- A2: F-3 in `assistant/faithful.ts`, with a regression test for the sign
  error. Existing production code; it stands alone.
- A3: F-1 and F-4 in `inference-gate`: results attributed by position and id;
  `compare_venue_prices` in `TOOL_SOURCES`; `lib/market-intel` in the scanned
  files.
- A8: AI-10 and F-5 in the tool loop: tool inputs screened, destination
  approval read from the rights registry, "own records" taken from the
  provenance table, an action tool runs only when the `authorizeAction` hook
  returns exactly `true`.
- A9: usage accounting (section 10).

**Action tools.** The ops assistant has two, both paper only. In the new loop
they run through `authorizeAction` with the same operator authorization and
the same confirmation step as today. No live-money tool moves onto the new
loop under this plan. The Sports Agent keeps its own loop and
`authorizeExecution`. If a live-money tool is ever proposed for the new loop,
VG-6 to VG-9 and AU-2 must be closed first (section 9).

**The existing loop is retained (approved, decision 11).** The loop in
`assistant/runtime.ts` and `execute.ts` stays in the codebase as the rollback.
The agent switch selects the loop; off means the existing loop, exactly as
today. Parity on the 119-question eval is the condition for turning the new
loop on, not for deleting the old one. Removal is a separate pull request
with its own review and authorization, and is not scheduled in this plan.

**Integration**: no interface elements. This sits underneath the chats.

| Surface       | Change                                                                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Ops assistant | First. Moves onto the new tool loop and gated model behind the switch. Tool names, descriptions, schemas and operator authorization unchanged. |
| User chats    | Phase C, and only the provider wrapper, failure classification and usage recording, subject to section 11.                                     |
| Failover      | Stays off. No second provider is approved (D-191, AGENT-03).                                                                                   |
| Delegation    | Stays a test harness. Mandates are Stage 3 (Task 117).                                                                                         |
| API, frontend | None new. Budget alerts appear in the existing `/ops/events`.                                                                                  |

**Dependencies:** the assistant eval workflow; decision 2; decision 12.

**Acceptance tests**

- Assistant eval: no regression against the last recorded run; refusals stay
  refusals. The same questions are answered by both loops and compared.
- Prompt injection in a tool result, an ambiguous or reused tool id, a tool
  not on the allowlist, another user's data, provider failure, retry
  exhaustion and duplicate execution: each refused or bounded, each with a
  test.
- Conformance suite passes for the one real provider adapter, including
  two-round tool calls and the error surface.
- An action tool runs only when `authorizeAction` returns exactly `true`; the
  pinned action names are unchanged.
- Switch off: the existing loop serves every request and no new-loop code is
  reached (import or call trace test).
- Every model call leaves one usage record; a synthetic spend above the
  threshold produces one alert, once.
- `forecastModelVersion()` is unchanged.

## 8. Implementation checklist

Responsible parties: **F** founder (decisions, authorizations, switches,
merges); **I** implementer; **R** independent reviewer, never the author of
the change; **C** counsel.

Every pull request below, without exception:

1. Starts only after the founder authorizes that pull request by name.
2. Is narrowly scoped to the files listed.
3. Has a regression test for each finding it closes, which fails on the old
   code.
4. Passes independent review (R), the full suite, root lint, typecheck and all
   six CI checks.
5. Records local database evidence: a fresh temporary PostgreSQL migrated from
   zero through the newest migration, the database-backed tests run serially,
   the recovery drill, the commit, the migration count and the results; the
   temporary database is deleted. Any later change to code, schema or tests
   voids it.
6. Documents its residual risks and proves its switch defaults to off.
7. Is merged only on explicit founder approval. No automerge label.

### Gate 0 · before any code

| #   | Item                                                                   | Files                                     | Who    | State                                                                         |
| --- | ---------------------------------------------------------------------- | ----------------------------------------- | ------ | ----------------------------------------------------------------------------- |
| 0.1 | This plan reviewed; each decision in section 13 answered and recorded. | This file                                 | F      | **Open.** Decisions 1 to 10, 13 to 15 and 19 unanswered.                      |
| 0.2 | Evidence for #580 and #581 on main.                                    | `pr-576-review.md` section 11             | I, R   | **Run by I, passed.** Independent repeat by R open.                           |
| 0.3 | Production read-only check.                                            | `pr-576-review.md` section 11             | F or I | **Done** for migrations, health and deployments. Signed-in workflow open (F). |
| 0.4 | Residuals recorded with owner and gate.                                | Section 12, `pr-576-review.md` section 11 | I      | **Done**, for founder acceptance.                                             |
| 0.5 | Inventory of data rights per source and use.                           | `capability-audit.md`                     | I, C   | **Inventory done.** Rulings open (F, C).                                      |

### Phase A · close blockers, nothing visible

| #   | Pull request                   | Files                                                                            | Depends on | Approval gate                 |
| --- | ------------------------------ | -------------------------------------------------------------------------------- | ---------- | ----------------------------- |
| A1  | Four default-off switches      | `server/src/env.ts` (frozen)                                                     | Gate 0     | Decision 1 (freeze exception) |
| A2  | F-3 answer faithfulness        | `assistant/faithful.ts`, its test                                                | Gate 0     | Authorization of A2           |
| A3  | F-1, F-4 rights gate           | `inference-gate/gate.ts`, `provenance.ts`, `gate.test.ts`                        | Gate 0     | Decision 2                    |
| A4  | Market intelligence            | `market-intel/*`, `costs/fees.ts`, `contract-spec/equivalence.ts`                | A3         | Decisions 3, 8                |
| A5  | Portfolio readers (R2, R4, R5) | `portfolio-intel/*`, `gate2/payout-route-check.ts`, `routes/ops-portfolio.ts`    | Gate 0     | Authorization of A5           |
| A6  | Simulator hardening            | `external-exec-sim/*`, `gate2/stage2-reach.test.ts`                              | A4         | Authorization of A6           |
| A7  | Order log and write-off        | `server/drizzle/migrations/0092_*.sql`, `server/src/db/*`, `external-exec-sim/*` | A6         | Decisions 5, 9                |
| A8  | Tool loop (AI-10, F-5)         | `agent-infra/*`, `inference-gate/*`                                              | A3         | Authorization of A8           |
| A9  | Usage accounting               | `server/drizzle/migrations/0093_*.sql`, `server/src/db/*`, `agent-infra/*`       | A8         | Decision 15 (migration 0093)  |

Acceptance criteria are the lists in sections 4 to 7 and 10. For A1: each
flag unset means off, each is read independently, and no flag enables
another. A1 to A9 change nothing a user or operator can see.

Phase A for one capability does not wait for another's, except where the
table says so. Order where nothing else decides: A1, A2, A3, then A4 and A5
together, then A6, A7, A8, A9.

### Phase B · operator only, one switch each

| #   | Pull request                    | Files                                                                                                  | Depends on     | Approval gate               |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------- | --------------------------- |
| B1  | Comparison in the ops assistant | `assistant/tools-slate.ts`, `inference-gate/provenance.ts`                                             | A1, A3, A4     | Decision 16 for this switch |
| B2  | Portfolio change in the preview | `routes/ops-preview.ts`, `assistant/tools-portfolio.ts`, `PreviewSections.tsx`, `DecisionPanel.tsx`    | A1, A5         | Decision 16 for this switch |
| B3  | Simulated routing               | `routes/ops-preview.ts`, an existing `assistant/tools-*.ts` file, `ConfirmStep.tsx`, `FlowPreview.tsx` | A1, A7, B1     | Decisions 6, 16             |
| B4  | Assistant on the new loop       | `assistant/runtime.ts`, `assistant/execute.ts`, `assistant/tools.ts`                                   | A1, A2, A8, A9 | Decisions 11, 16            |

Each capability is turned on separately, by the founder, in production, for
operators only. Each uses existing operator authorization on the server.
Before the founder is asked to accept a capability:

- End-to-end operator scenario with simulated funds, recorded.
- Audit events and logs for the capability are visible in `/ops/events`.
- The switch is turned off and on once in production and the old behaviour is
  confirmed while it is off (section 14).
- The kill switch still serves market consensus.

**Founder acceptance of Phase B, per capability, is required before that
capability's Phase C item.**

### Phase C · users, existing pages

| #   | Pull request                 | Files                                                                                             | Depends on      | Approval gate     |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------- | --------------- | ----------------- |
| C1  | Compare page                 | `routes/market-aggregate.ts`, `aggregator/aggregate.ts`, `ComparePage.tsx`, `ComparisonTable.tsx` | B1 accepted     | Decisions 3, 17   |
| C2  | Paper portfolio risk summary | `routes/paper.ts`, `PaperPortfolioSection.tsx`, paper adapter under `portfolio-intel/`            | B2 accepted     | Decisions 7, 17   |
| C3  | Provider wrapper, user chats | To be scoped after decision 18                                                                    | B4 accepted     | Decisions 17, 18  |
| C4  | Documentation                | Capability audit, review register, runbooks, user documentation                                   | Each activation | None beyond merge |

Acceptance for every Phase C item: desktop and mobile browser tests,
keyboard and screen-reader checks on the new elements, error and
"unavailable" states, paper and live separation, and the capability's own
list above. Simulated routing reaches users only under decision 19; otherwise
it stays operator only. A capability with an open blocker waits alone; the
others ship.

**Not scheduled:** removal of the existing assistant loop (decision 11).

## 9. Security remediation track

These findings are in live trading code. They are from
`docs/security/spending-cap-review-2026-12-23.md` and the capability audit.

**Gating rule (approved, decision 12).** Each pull request on this track runs
in parallel with capability integration once the founder authorizes it by
name. An open finding here **blocks live trading activation**. It does not
block research, paper or simulated functionality that does not use the
affected code. Nothing in Phases A to C reserves, checks or records real
spending.

"Live trading activation" here means any step that newly lets real funds
move: live external execution, the Stage 3 pilot, raising a cap, or routing a
live-money tool through the new loop. Trading that is already live in
production is exposed to these findings today; the order below puts those
first.

| #   | Findings                 | What                                                                                                                                       | Files                                                                 | Approval gate                  |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------------------------------ |
| S1  | SC-2                     | `guardSpend` reserves atomically, issues, and reverses on failure. Does not constrain a direct on-chain call and must not be described so. | `spending-cap.ts`, `routes/market-trade.ts`, `routes/combos-trade.ts` | Authorization of S1            |
| S2  | VG-1                     | `hedgePolicyGate` refuses a NaN size or budget. Rated high until assessed; assess first.                                                   | `agent/policy.ts`                                                     | Authorization of S2            |
| S3  | VG-6 to VG-9, AU-2, AU-3 | Zero-output buy refused and exposure never skipped; type-violating inputs refused; expiry checked; refusal code names the real cause.      | `agent/trade-simulation.ts`, `agent/execution-gate.ts`                | Authorization of S3            |
| S4  | SC-4                     | A reversal lands on the reservation's own day; idempotent.                                                                                 | `spending-cap.ts`, `circle/finalize.ts` (**frozen**)                  | Decision 13 (freeze exception) |
| S5  | SC-1, SC-5               | Reads and write on the locked transaction; bounded fail-closed under load.                                                                 | `spending-cap.ts`                                                     | Authorization of S5            |
| S6  | SC-3                     | Lock keyed on the owner's user id.                                                                                                         | `spending-cap.ts`                                                     | Authorization of S6            |
| S7  | VG-2, VG-3               | NaN price reports drift; paper per-trade limit refuses NaN.                                                                                | `combos/combo-drift.ts`, `paper/paper-core.ts`                        | Authorization of S7            |
| S8  | VG-4                     | Institution spend gate refuses non-finite values.                                                                                          | `custody/custody-policy.ts` (**frozen**)                              | Decision 14 (freeze exception) |
| S9  | SC-6, SC-7, SC-9         | Sub-cent amounts counted; ceiling in `recordSpending`; strict cap parsing. A column type change would need its own migration and approval. | `spending-cap.ts`                                                     | Authorization of S9            |
| S10 | SC-8                     | Client copy for `cap_unavailable`.                                                                                                         | `client/src/features/markets/trade-error-copy.ts`                     | Authorization of S10           |

VG-5 (`agent-chat.ts:2388`) is display only and is not scheduled: the file
carries the forecast version (section 11).

**Acceptance tests**

- S1: ten concurrent $400 requests against a $500 cap record one; a failed
  issue leaves the ledger unchanged; valid sequential behaviour is identical
  to today (8,000 random operations, old against new).
- S3: a zero-output quote on a buy is refused; an expired simulation is
  refused; a policy breach after confirmation returns its own code.
- S4: reserve on day D, reverse on D+1: D changes, D+1 does not; reversing
  twice changes nothing; a test at UTC midnight.
- S5: five and eight concurrent reservations at pool size 5 complete or fail
  closed inside a stated bound; other queries are not starved.
- Every NaN, infinite, negative and non-number input on every changed
  function is refused, with a mutation check by the reviewer.
- Database-backed tests for `spending-cap.ts` are local evidence; CI skips
  them.

## 10. Model spend and token usage accounting

Today no model call is recorded, so cost cannot be reported and the budget
alert in `agent-infra/budget-alert.ts` has nothing to read.

**Requirements**

- **Persistent.** One record per model call, written to the database, not to
  logs alone. Logs are not queryable history and are not kept.
- **What a record holds:** time, surface (ops assistant, home chat, Sports
  Agent, research agents, eval), provider, model, input tokens, output tokens,
  cache read and cache write tokens, the price table version used, computed
  cost, outcome (ok, refused, failed and the failure kind), and a request id.
- **What it never holds:** prompt text, tool results, answers, or any
  restricted data. User attribution is an internal user id or none; no email,
  wallet address or name.
- **Append only**, with the insert-only and TRUNCATE guards of 0086 and 0091.
- **Prices are versioned data**, not constants in code, so a price change does
  not rewrite history.
- **Failures count.** A call that failed after tokens were billed is recorded.
  A failure to write the record never fails the user's request, and is itself
  logged and alerted.
- **Budget alert** reads the stored records and raises through the existing
  ops alert routing into `/ops/events`: one alert per threshold crossing, not
  one per call.
- **Reporting** through the existing ops assistant and ops pages. No new page.
- **Retention** is the founder's decision (decision 15).

**Migration 0093** creates the table. It is subject to separate approval
(decision 15): approving this plan does not approve the migration, and the
number is confirmed when the pull request is opened. Until then no usage is
persisted and B4 does not start.

**Acceptance tests**

- One record per call on every wired surface, including a streamed call, a
  refused call and a call that failed mid-stream.
- Stored totals equal the provider's reported usage for a recorded fixture.
- No content field exists in the schema (schema test) and none is written
  (runtime scan of a recorded run).
- UPDATE, DELETE and TRUNCATE refused (database evidence).
- A synthetic spend above the threshold produces one alert, once.
- With the record write forced to fail, the request still completes and one
  alert is raised.

## 11. Forecast version

`forecastModelVersion()` (`agent-chat.ts`) hashes the Sports Agent's prompt,
tool names and tool descriptions, together with the model id and the estimator
weights. Every stored forecast carries it. A change
splits the forecast ledger and the calibration record and resets the evidence
behind the promotion criteria.

**Rules**

1. No tool is added to, removed from, renamed in or re-described in
   `agent-chat.ts`. The prompt is not edited.
2. No file in a frozen model family's import closure is edited. Run
   `vault/frozen-versions.test.ts` before any other test on a change that
   could reach one.
3. Each pull request that touches a chat, a tool handler, the aggregator or a
   provider call adds or keeps a test that pins the current version string,
   and records the value before and after in its description.
4. A change that would alter the version stops. It is not merged on the
   implementer's judgement. It needs explicit founder approval, recorded as a
   decision, with the new version, the reason and the effect on calibration
   history stated first.
5. Results a tool returns may gain fields (the comparison verdict, the `risk`
   block) only where the tool's name and description stay as they are, and
   only where rights allow the data into model context.

**Open question (decision 18).** The first version of this plan said the
Phase C provider wrapper leaves the version unchanged. The capability audit
says changes to `research-chat.ts` are inside the hashed forecast closure and
need a founder decision and a new model version. These disagree. Before C3 is
scoped, the implementer establishes by test which is true. If the wrapper can
sit outside the closure (Gate 0 reading: `forecastModelVersion()` itself takes
only the model id, prompt, tool names and descriptions, and weights, so a
wrapper that changes none of them leaves it unchanged; the frozen-family
closure is still to be tested), C3 proceeds under rule 3. If it cannot, C3 waits for
the founder's decision; the ops assistant integration (B4) is unaffected
because the ops assistant is not part of the forecast version.

## 12. Residual risk register

Finalized under Gate 0 on 2026-12-23, for the founder's acceptance. AU-1 to
AU-3 and VG-1 to VG-4 were re-read in the code at `0d1b31bc` and are still
present; the other rows rest on their source reviews.

Severity is as recorded in the source review; "n/r" means the source did not
rate it. Owner is who closes it. Every row needs the founder's acceptance or
closure evidence (a test name and a commit) before its gate opens.

| Ref     | Risk                                                                                                                                                                                       | Severity                   | Affects               | Closed by        | Gate it holds                         |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- | --------------------- | ---------------- | ------------------------------------- |
| F-1     | Rights gate attributes results by call id and tool name.                                                                                                                                   | n/r                        | Agent, market intel   | A3               | Phase B                               |
| F-2     | NaN cap or limit in the trade check.                                                                                                                                                       | n/r                        | Live trading          | **#580, closed** | None                                  |
| F-3     | Faithfulness check ignores sign; loose integers; slow pattern.                                                                                                                             | n/r                        | Ops assistant (live)  | A2               | B4                                    |
| F-4     | Comparison tool missing from the source table.                                                                                                                                             | n/r                        | Market intel          | A3               | B1                                    |
| F-5     | A tool can claim "own records"; no gate on action tools.                                                                                                                                   | n/r                        | Agent                 | A8               | B4                                    |
| AI-4    | Workflow validator misses phrasings.                                                                                                                                                       | Stated limit               | Agent                 | Not closed       | None; a pass is never called proof    |
| AI-10   | Tool inputs unscreened; destination list from the caller.                                                                                                                                  | n/r                        | Agent                 | A8               | B4                                    |
| R2      | Forecast, as-of, kickoff and costs from the caller.                                                                                                                                        | High (PI-1)                | Portfolio             | A5               | B2                                    |
| R4      | Caller correlation model skips the floor.                                                                                                                                                  | High (PI-2)                | Portfolio             | A5               | B2                                    |
| R5      | Empty risk responses indistinguishable from none.                                                                                                                                          | High (PI-3)                | Portfolio             | A5               | B2                                    |
| PI-7    | No adverse assumption on draw positions.                                                                                                                                                   | Stated limit               | Portfolio             | Stated on screen | C2 (founder accepts the wording)      |
| EX-L    | A timed-out order holds limits for good.                                                                                                                                                   | n/r                        | Simulator             | A7               | B3                                    |
| EX-R    | Seed log can share fields by reference.                                                                                                                                                    | Low                        | Simulator             | A6               | B3                                    |
| EXEC-03 | Adapter unchecked against a real venue.                                                                                                                                                    | By design                  | Simulator             | Not closed       | Live external execution (not planned) |
| AU-1    | Equivalence ignores no-outcome handling.                                                                                                                                                   | n/r                        | Market intel          | A4               | B1                                    |
| AU-2    | Simulation expiry not checked.                                                                                                                                                             | n/r                        | Live trading          | S3               | Live trading activation               |
| AU-3    | Refusal code names the wrong cause.                                                                                                                                                        | n/r                        | Live trading          | S3               | Live trading activation               |
| MKT-02  | USD and USDC equivalence undecided.                                                                                                                                                        | Decision                   | Market intel          | Decision 8       | C1                                    |
| RT-1    | The inference gate is off in production (`INFERENCE_GATE` is not set), so chat tools can send data from sources with no model-use right to the provider. Exists today.                     | Decision                   | Chats (live)          | Decision 25      | Any new data into model context       |
| RT-2    | Kalshi prices are displayed and used for paper fills; commercial use is recorded as not permitted. Exists today.                                                                           | Decision                   | Compare, paper (live) | Decision 3       | Kalshi rows in B1 and C1              |
| RT-3    | ESPN and Sportradar decide settlements; that use is unverified. Exists today.                                                                                                              | Decision                   | Settlement (live)     | Decision 3a      | None in this plan                     |
| SC-1    | Pool starvation; fails closed.                                                                                                                                                             | Medium                     | Live trading          | S5               | Live trading activation               |
| SC-2    | `guardSpend` takes no lock.                                                                                                                                                                | Low to medium              | Live trading          | S1               | Live trading activation               |
| SC-3    | Lock key changes when a sibling wallet is created.                                                                                                                                         | Low                        | Live trading          | S6               | Live trading activation               |
| SC-4    | Reversal lands on today's row.                                                                                                                                                             | Medium                     | Live trading          | S4               | Live trading activation               |
| SC-5    | Spend recorded without a spend if the lock transaction dies.                                                                                                                               | Low                        | Live trading          | S5               | Live trading activation               |
| SC-6    | Amounts under half a cent not counted.                                                                                                                                                     | Low                        | Live trading          | S9               | Live trading activation               |
| SC-7    | `recordSpending` has no ceiling.                                                                                                                                                           | Info                       | Live trading          | S9               | None                                  |
| SC-8    | Misleading client copy.                                                                                                                                                                    | Low                        | Live trading          | S10              | None                                  |
| SC-9    | User cap is free text.                                                                                                                                                                     | Low                        | Live trading          | S9               | Before any code writes the column     |
| VG-1    | Hedge policy gate has no finite check. Assessed 2026-12-23: its one caller passes a size computed from a bigint, limits validated as finite, and a database sum, so no NaN path was found. | Low (proposed; R confirms) | Live trading          | S2               | Live trading activation               |
| VG-2    | NaN price reports no drift.                                                                                                                                                                | Medium                     | Combos                | S7               | Live trading activation               |
| VG-3    | Paper per-trade limit passes NaN.                                                                                                                                                          | Low                        | Paper                 | S7               | None                                  |
| VG-4    | Institution spend gate compares with `>`.                                                                                                                                                  | Medium                     | Custody               | S8               | Live trading activation               |
| VG-5    | Display only.                                                                                                                                                                              | Info                       | Sports Agent          | Not scheduled    | None                                  |
| VG-6    | Zero-output quote skips the exposure limit.                                                                                                                                                | Low                        | Live trading          | S3               | Live trading activation               |
| VG-7    | Non-bigint balance or unknown direction not refused.                                                                                                                                       | Low                        | Live trading          | S3               | Live trading activation               |
| VG-8    | Fields read twice; `toFixed` on a non-number.                                                                                                                                              | Info                       | Live trading          | S3               | None                                  |
| VG-9    | Null price or empty output skips drift comparison.                                                                                                                                         | Low                        | Live trading          | S3               | Live trading activation               |
| MG-7    | The table owner can bypass append-only guards.                                                                                                                                             | Stated limit               | 0091, 0092, 0093      | Not closed       | None; stated in each runbook          |
| MG-9    | CI runs no database test.                                                                                                                                                                  | Process                    | Everything            | Decision 10      | Local evidence stays mandatory        |
| Spend   | No model spend recorded.                                                                                                                                                                   | Gap                        | Agent                 | A9               | B4                                    |
| Stream  | Provider interface unproven with streaming.                                                                                                                                                | Gap                        | User chats            | C3               | C3                                    |
| Version | Whether the provider wrapper changes the forecast version.                                                                                                                                 | Open                       | User chats            | Decision 18      | C3                                    |

## 13. Founder decision register

Three states. **Approved**: the founder has said so, with the date. Nothing
else is treated as approved. **Recommended**: awaiting the founder, with the
implementer's recommendation. **Pending**: the founder's, or the founder's
and counsel's, with no recommendation that can stand in for the answer.

### Approved

| #   | Decision                                                                                                                                                                                   | Date       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| 11  | The existing assistant loop is retained as the rollback. Its removal needs a separate review and authorization.                                                                            | 2026-12-23 |
| 12  | Security remediation may run in parallel with integration once each item is individually authorized. Open live trading findings block live trading activation, not research or simulation. | 2026-12-23 |
| 20  | Model spend and token usage accounting must be persistent. (The migration is decision 15 and is not approved by this.)                                                                     | 2026-12-23 |
| 21  | Integrate into existing pages, tools and workflows; no unnecessary new pages, duplicate services or interface complexity. The four capabilities are to be made functional.                 | 2026-12-23 |
| 22  | Documentation changes to PR #579. Nothing else.                                                                                                                                            | 2026-12-23 |

### Recommended, awaiting the founder

| #   | Decision                                                                                                                                             | Recommendation                                                                   | Holds        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------ |
| 1   | Four owner switches, off by default, in frozen `env.ts`.                                                                                             | One recorded freeze exception adding four flags, as #559 did.                    | A1, all of B |
| 2   | `lib/inference-gate` is not in the freeze list although the register says it is. Fix F-1 and F-4 as ordinary changes, or add it to the freeze first? | Ordinary changes, with independent review.                                       | A3           |
| 4   | Until a source is cleared for model use, comparison data stays out of every chat's model context.                                                    | Yes. The chat-side benefit is limited until then.                                | B1, C1       |
| 5   | Operator write-off for stuck simulated orders (EX-L), with the requirements in section 6.                                                            | Yes; without it the simulator can lock itself permanently.                       | A7           |
| 6   | Simulated routing fills are not posted to the ledger.                                                                                                | Yes.                                                                             | B3           |
| 7   | A risk summary on each user's paper portfolio.                                                                                                       | Yes, after the founder has used the operator version.                            | C2           |
| 8   | Are USD and USDC contracts "equivalent" for comparison?                                                                                              | Equivalent, with a visible note.                                                 | C1           |
| 9   | Migration 0092 for the simulated order log.                                                                                                          | Yes.                                                                             | A7           |
| 10  | Keep local database evidence mandatory for every pull request.                                                                                       | Yes; a database in CI is a separate decision.                                    | Everything   |
| 13  | Freeze exception for `circle/finalize.ts` (SC-4).                                                                                                    | Yes, disclosed to the external reviewer and re-verified.                         | S4           |
| 14  | Freeze exception for `custody/custody-policy.ts` (VG-4).                                                                                             | Yes, same conditions; lower urgency since NaN no longer reaches it from the cap. | S8           |
| 15  | Migration 0093 for model usage records, and their retention period.                                                                                  | Yes; keep records indefinitely (they hold no content).                           | A9, B4       |
| 19  | Simulated routing for users.                                                                                                                         | No for now; operator only.                                                       | None         |

### Pending

| #   | Decision                                                                                                                                                                                                                             | Whose   | Holds                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- | ------------------------ |
| 3   | Kalshi: the registry prohibits commercial use, the Compare page shows its prices. Which is correct? Until answered, the new labels exclude Kalshi.                                                                                   | F and C | Kalshi rows in B1 and C1 |
| 3a  | Display and model-context permission for each other source, `the-odds-api` first.                                                                                                                                                    | F and C | That source's rows       |
| 25  | Rights gate in production: set `INFERENCE_GATE` to `audit` (measures, withholds nothing), to `enforce` (withholds uncleared data; chat answers lose content), or leave it off. Recommended: `audit` first, then decide on `enforce`. | F and C | RT-1                     |
| 16  | Operator activation, one decision per capability, after its Phase A is verified.                                                                                                                                                     | F       | Each of B1 to B4         |
| 17  | User activation, one decision per capability, after the founder has used its operator version.                                                                                                                                       | F       | Each of C1 to C3         |
| 18  | Forecast version: if the provider wrapper cannot sit outside the hashed closure, approve a new version or leave the user chats as they are.                                                                                          | F       | C3                       |
| 23  | Authorization of each pull request by name (A1 to A9, B1 to B4, C1 to C4, S1 to S10), and of each merge.                                                                                                                             | F       | That pull request        |
| 24  | Merging this plan.                                                                                                                                                                                                                   | F       | Gate 0                   |

Decisions 1 to 10 are the ten of the first version, unchanged in meaning.
None of them has been approved.

## 14. Activation controls and rollback

**Four switches, independent, off by default** (names proposed; set in A1):

| Switch             | On means                                                                | Off means (today's behaviour)                       |
| ------------------ | ----------------------------------------------------------------------- | --------------------------------------------------- |
| `MARKET_INTEL`     | Comparison rows carry verdict, net price and labels.                    | `compare_game` and the Compare page exactly as now. |
| `PORTFOLIO_INTEL`  | Preview and paper portfolio carry the portfolio change and risk blocks. | Sections absent; responses unchanged.               |
| `EXEC_SIM_ROUTING` | The routing endpoint, tool and panel are available to operators.        | Endpoint returns not found; no tool; no panel.      |
| `AGENT_INFRA`      | The ops assistant uses the new loop.                                    | The existing loop serves every request.             |

- A switch is a server-side read. The client learns of it only from the
  response, so a stale client cannot turn a capability on.
- No switch implies another. Where one capability needs another (routing needs
  equivalence), the dependent one refuses with a stated reason when its
  dependency is off.
- Operator and user exposure are separate values of a switch, so Phase C is a
  second deliberate act, not a side effect of Phase B.
- Only the founder sets a switch in production. Production flags are sensitive
  variables whose values cannot be read back, so each activation is proved by
  an observable response and recorded with the time.
- Existing controls sit above all four: the forecast kill switch,
  `VENUE_DATA_ENABLED`, `INFERENCE_GATE`, `PAPER_TRADING`.

**Rollback, in order of preference**

1. **Switch off.** Unset the variable and redeploy. Verify with the response
   that proved activation. Target: the previous behaviour within one deploy.
   No data is removed.
2. **Revert the pull request.** Each is narrowly scoped so a revert is one
   commit. A revert never removes a migration.
3. **Deployment rollback** to the previous production deployment, if a deploy
   itself is at fault.

**Per capability**

| Capability             | Rollback                                                                                        | What remains afterwards                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Market intelligence    | `MARKET_INTEL` off.                                                                             | One line per conversation or decision and game on `/ops/events`, which stays.                                       |
| Portfolio intelligence | `PORTFOLIO_INTEL` off.                                                                          | One line per preview and answer on `/ops/events`; the readers are read only.                                        |
| Simulated routing      | `EXEC_SIM_ROUTING` off.                                                                         | Rows in the 0092 table and its lines on `/ops/events`. They are simulation records, are not in the ledger and stay. |
| Agent infrastructure   | `AGENT_INFRA` off, `AGENT_INFRA_CHAT` off, `AGENT_INFRA_AGENT` off (D-204): the existing loops. | Usage records in the 0093 table stay. Usage recording continues on the existing loop.                               |

**Migrations are forward only.** 0092 and 0093 add tables and nothing else:
no change to an existing table, so the previous code runs unchanged against
the new schema and a code rollback needs no schema rollback. Append-only
tables are not dropped to roll back. Each migration pull request states this
and proves it by running the previous commit's suite against the migrated
database.

**Rollback is rehearsed, not assumed.** Each Phase B acceptance includes one
off-and-on cycle in production. For `AGENT_INFRA` a controlled evaluation on
made-up data replaces the live run on both loops (D-203), and the existing loop's tests keep running in CI for
as long as it exists.

**After any deployment:** health, migration state by read-only check, a
signed-in workflow, operator permissions, logs, and the rollback path.
Deployment is recorded separately from activation.

## 15. Order of work

1. Gate 0.
2. A1 (switches), A2 (F-3), A3 (rights gate).
3. A4 and A5; then A6, A7; A8, A9.
4. Phase B, one capability at a time, each behind its switch: market
   intelligence, portfolio intelligence, simulated routing, then the ops
   assistant's move to the new loop.
5. Founder use and acceptance of each; then that capability's Phase C item.
6. The security track runs alongside from step 2, in the order S1 to S10, each
   when authorized.

## 16. Not in this plan

Real external order execution; production seeding; Phase 5 geofencing
enforcement; a second model provider or failover; optimizer allocations (no
approved signal); mandates and delegated trading; any change to a frozen
model or to the Sports Agent's prompt and tool list; removal of the existing
assistant loop; a database in CI.

**Evidence limitation.** Statuses in section 1 were read from the repository
and its deployment records on 2026-12-23. Findings and severities are taken
from the three source reviews and were not re-derived from the code for this
revision. Each is re-verified when its pull request is opened.

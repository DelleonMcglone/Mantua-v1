# Capability integration and activation plan · 2026-12-23

For founder review. **Nothing in this plan is implemented.** It covers the four
modules merged in PR #576 (`server/src/lib/market-intel`, `portfolio-intel`,
`external-exec-sim`, `agent-infra`) and how to make them functional inside
Mantua. Sources: `docs/ops/testing/capability-audit.md`,
`docs/ops/testing/pr-576-review.md` sections 8 to 10, and a read of the
current routes, tools and pages on main at `bb55ccb3`.

## 1. What stays fixed

- **Execution stays simulated.** No real venue adapter, credentials, signing or
  network client is added. `external-exec-sim/isolation.test.ts` stays and is
  extended to every new file that imports the module.
- **No production seeding. No Phase 5 enforcement.** The location provider
  stays deny-all and unwired from trading routes.
- **Forecasting controls.** D-163 stands: no approved signal, so the optimizer
  keeps returning "no action". No frozen model file is touched
  (`vault/frozen-versions.test.ts`). `forecastModelVersion()` hashes the Sports
  Agent's prompt, tool names and tool descriptions, so **no tool is added to,
  renamed in or re-described in `agent-chat.ts`**; a test pins the version.
- **Security freeze.** No path in `scripts/security/review-freeze.paths` is
  edited without a recorded exception. The only one this plan asks for is
  decision 1 below.
- **Rights (D-191).** No source is cleared for model-provider use today, so no
  venue or sportsbook price reaches a model through these modules until the
  registry says otherwise.
- **Evidence.** Every phase ends with independent review, the local database
  evidence of review section 10, and the six CI checks.

## 2. Findings that change the picture

1. **The rights gate is not frozen.** Register rows F-1 and F-4 call
   `lib/inference-gate` a frozen path. It is not in the freeze list. Both can
   be fixed as ordinary changes (decision 2).
2. **There are two stacks.** The user stack (Compare page, chat paper trades,
   `paper_*` tables) is keyed by user. The operator stack (ledger, previews,
   decisions, `paper_sim_*`) has no user id. Each capability is activated on
   the operator side first and reaches users only through an existing user
   page.
3. **Kalshi is treated two ways.** The rights registry records Kalshi
   commercial use as prohibited and the recorded adapter is blocked, yet the
   live Compare page already shows Kalshi prices from its public API. The new
   comparison engine would mark Kalshi restricted. This needs one ruling
   (decision 3).
4. **A gate would fail on a name.** The Stage 2 reach test forbids any import
   path from the ops routes to code containing `cancelOrder`. The simulator
   uses that name. It is renamed before anything imports it.
5. **Two things already exist.** The chats already compare venues
   (`mantua_compare_platforms`, `mantua_prediction_market_prices`,
   `compare_game`), and the ops assistant already has its own tool loop. The
   plan upgrades those in place; it does not add parallel ones.

## 3. Phases

| Phase | What                                                                 | Who sees it     |
| ----- | -------------------------------------------------------------------- | --------------- |
| A     | Close the activation blockers. No surface changes.                   | Nobody          |
| B     | Operator activation: ops assistant, trade preview, `/ops/flow`.      | Operator only   |
| C     | User activation on existing pages: Compare, paper portfolio.         | Signed-in users |
| Later | Not in this plan: real execution, a second model provider, mandates. | Nobody          |

Phase B starts only when every Phase A item for that capability is verified.
Phase C starts only after the founder has used Phase B.

## 4. Market intelligence

**Outstanding findings**

| Ref    | Finding                                                                                              | Blocks |
| ------ | ---------------------------------------------------------------------------------------------------- | ------ |
| F-4    | `compare_venue_prices` has no entry in the gate's source table; the completeness test would miss it. | B      |
| MKT-03 | No stored-data loader. Kalshi fees ignore the round-up schedule in `costs/fees.ts`.                  | B      |
| MKT-02 | USD and USDC are "not equivalent" until the owner decides (decision 8).                              | C      |
| Note   | `ranked` still lists usable rows when no best price is named.                                        | B      |
| Rights | Every source is unverified or suspended for model use; `the-odds-api` is unverified for display.     | Chat   |

**Remediation (Phase A)**

- A loader over the existing readers `getCrossVenue` and `getExecutablePrice`
  (`venue-data`), and `priceComparison` (`aggregator`) for the user stack. No
  new fetch code.
- Add the tool to `TOOL_SOURCES` and add `lib/market-intel` to the test's
  scanned files.
- Fix the Kalshi fee round-up in `costs/fees.ts`, or keep Kalshi rows labelled
  "fees not computable" (today's behaviour).
- Empty `ranked` when no best price is named.
- Rename one of the two functions called `compareVenues`.

**Integration**

| Surface       | Change                                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API           | No new endpoint. `GET /api/markets/aggregate` gains, per row: the equivalence verdict, net price after fees, and the executable or reference label.      |
| Ops assistant | `compare_game` returns the same fields. No second comparison tool.                                                                                       |
| User chats    | No tool added or re-described. The two existing comparison handlers call the new engine internally. Prices stay out of model context until rights allow. |
| Frontend      | `ComparePage` / `ComparisonTable`: one "same contract?" badge and a net-of-fees figure. No new page.                                                     |

**Dependencies:** decision 3 (Kalshi), decision 8 (USD/USDC), `venue-data`
recordings for the operator stack (the `VENUE_DATA_ENABLED` switch is yours).

**Acceptance tests**

- A venue or reference without display rights shows no price, time or source,
  on the API and on the page (browser test).
- With any model destination, every row is restricted and the loader is not
  called.
- Compare page parity: existing `compare.spec.ts` and `compare-parity.spec.ts`
  pass unchanged for all 17 leagues; a new case covers "not the same contract".
- `forecastModelVersion()` is unchanged.

## 5. Portfolio intelligence

**Outstanding findings**

| Ref  | Finding                                                                                         | Blocks |
| ---- | ----------------------------------------------------------------------------------------------- | ------ |
| R2   | Forecast loader, as-of, kickoff and costs are the caller's once a signal is approved.           | B      |
| R4   | Caller-supplied correlation models skip the conservative floor and already change risk figures. | B      |
| R5   | An empty list of risk responses cannot be told apart from "none active".                        | B      |
| PI-7 | No adverse assumption is applied to draw positions (stated, not modelled).                      | C      |
| Gate | `gate2/payout-route-check` does not list the new files.                                         | B      |
| Auth | Ops portfolio routes use the cron secret; ops pages send the ops key.                           | B      |

**Remediation (Phase A)**: three database readers, after which the public entry
points accept no caller-supplied forecast, model or risk state.

- R2: forecasts and kickoff from the serving tables; costs from
  `estimateCostsAt`.
- R4: the stored correlation model (exposure, Task 024) with the floor applied
  to anything else.
- R5: `riskStatusAt`, returning "none active" or "unknown" explicitly; unknown
  refuses.
- Add the files to the payout-route check.

**Integration**

| Surface       | Change                                                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API           | No new operator endpoint: `POST /api/ops/preview` adds a "portfolio change" section (proposed, current, no action). `GET /api/paper/portfolio` adds a `risk` block in Phase C. |
| Ops assistant | Two read tools: `portfolio_change` (what-if) and `portfolio_joint_risk`. `exposure`, `scenarios` and `size_position` stay as they are.                                         |
| User chats    | None. `mantua_get_paper_portfolio` returns the same `risk` block in Phase C; its name and description do not change.                                                           |
| Frontend      | Operator: a section in `PreviewSections` and `DecisionPanel`. User: a short risk summary in `PaperPortfolioSection`. No new page.                                              |

The optimizer is not given a screen. Under D-163 its only output is "no
action", shown as one line where sizing is already shown.

**Dependencies:** an adapter from `paper_positions` to the portfolio view for
Phase C (decision 7); nothing else new.

**Acceptance tests**

- The public entry points reject any caller-supplied forecast, correlation
  model or risk state (import scan plus a runtime test).
- Risk state "unknown" refuses; "none active" proceeds.
- The view's parts sum exactly to the ledger (operator) and to the paper
  portfolio (user); mixed paper and real accounts are refused.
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

**Remediation (Phase A)**

- EX-L: an operator write-off, as a logged event that names the order, the
  reason and the operator, releases the held limits. It is the "authorized
  write-off procedure" the module header says is missing (decision 5).
- EX-R: type-check every event kind in `copyEvent`; refuse the log otherwise.
- Durability: migration 0092, one append-only table for the simulated order
  log, with the insert-only and TRUNCATE guards of 0086 and 0091. The
  `paper_sim_orders` table does not fit (no idempotency key, no attempt or
  reconcile events) and is left alone.
- Limits read through `readPolicy`. `docs/risk/policy.json` is not edited.
- The router refuses a leg whose contract is not "equivalent" (market
  intelligence) or that fails `checkExposure`.
- Rename `cancelOrder` (for example `withdrawOrder`) across the module.

**Integration**: the simulator becomes the routing rehearsal for an order that
already has a confirmed preview. It does not replace the paper engine
(Task 027) or chat paper trades (Task 109).

| Surface       | Change                                                                                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API           | One operator endpoint: `POST /api/ops/preview/:id/routing` runs the router and executor against simulated venues built from the preview's recorded books. `GET` returns the stored run. |
| Ops assistant | One read tool, `routing_rehearsal`, returning the stored run. No action tool.                                                                                                           |
| User chats    | None.                                                                                                                                                                                   |
| Frontend      | A "Simulated routing" panel in `ConfirmStep` and `FlowPreview`, with the word "Simulation" on every figure. No new page. No user surface in this plan.                                  |

Simulated fills are **not** posted to the ledger, so paper P&L and exposure are
not double counted (decision 6).

**Dependencies:** market intelligence (equivalence), the risk policy reader,
migration 0092, a confirmed preview.

**Acceptance tests**

- Isolation: no file reachable from the new route imports a network client,
  signer, wallet or credential; the venue is always the simulated one.
- The 600-seed property test and a crash-restart test run against the database
  log, not only the memory log (local database evidence).
- A stuck order is reported on every reconcile, blocks new orders, and is
  released only by a write-off event; the write-off is itself in the log.
- `gate2/stage2-reach.test.ts` passes with the new route listed.
- Browser: `trade-preview.spec.ts` and `flow.spec.ts` show the panel only after
  confirmation, labelled as a simulation.

## 7. Agent infrastructure

**Outstanding findings**

| Ref   | Finding                                                                                                      | Blocks       |
| ----- | ------------------------------------------------------------------------------------------------------------ | ------------ |
| F-2   | `agent/trade-simulation.ts:175-193` lets a NaN cap or limit through. **Live money path, in production.**     | Fix now      |
| F-3   | `assistant/faithful.ts` ignores sign, matches small integers loosely, and has a slow pattern. In production. | B            |
| F-1   | The rights gate attributes results by call id and tool name alone.                                           | B            |
| AI-10 | Tool inputs are unscreened; destination approval is a caller-supplied list.                                  | B            |
| F-5   | A tool can declare itself "own records"; no execution gate is wired to action tools.                         | B            |
| AI-4  | The workflow validator misses some phrasings. A pass is not proof.                                           | Stated limit |
| Gap   | No model spend is recorded anywhere, so the budget alert has nothing to read.                                | B            |
| Gap   | Both user chats stream; the provider interface has not been proven with streaming.                           | C            |

**Remediation (Phase A)**

- F-2 first, on its own pull request, with a regression test. It is a defect
  in today's trading check and does not depend on this plan.
- F-3, F-1, AI-10 and F-5 in `assistant/faithful.ts`, `inference-gate` and the
  tool loop: results attributed by position and id, tool inputs screened,
  destination approval read from the rights registry, "own records" taken from
  the provenance table, action tools routed through the existing
  `authorizeExecution`.
- Record token usage per model call (the response already carries it) and feed
  the budget alert through the existing ops alert routing.

**Integration**: no interface elements. This sits underneath the chats.

| Surface       | Change                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ops assistant | Moves onto the new tool loop and gated model. The old loop in `assistant/runtime.ts` and `execute.ts` is **deleted** once the 119-question eval shows parity. |
| User chats    | Phase C, and only the provider wrapper, failure classification and usage recording. Prompt, tools and model unchanged, so the forecast version is unchanged.  |
| Failover      | Stays off. No second provider is approved (D-191, AGENT-03).                                                                                                  |
| Delegation    | Stays a test harness. Mandates are Stage 3 (Task 117).                                                                                                        |
| API, frontend | None new. Budget alerts appear in the existing `/ops/events`.                                                                                                 |

**Dependencies:** the assistant eval workflow; decision 2.

**Acceptance tests**

- Assistant eval: no regression against the last recorded run; refusals stay
  refusals.
- Conformance suite passes for the one real provider adapter, including
  two-round tool calls and the error surface.
- A model reply with duplicate or reused call ids runs no tool.
- An action tool runs only through `authorizeExecution`; the four pinned action
  names are unchanged.
- A synthetic spend above the threshold produces one alert, once.
- `forecastModelVersion()` is unchanged after Phase C.

## 8. Decisions for the founder

| #   | Decision                                                                                                                                                                          | Recommendation                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 1   | Each capability needs an owner switch, off by default. Flags live in `env.ts`, which is frozen.                                                                                   | One recorded freeze exception adding four flags, as #559 did.  |
| 2   | `lib/inference-gate` is not in the freeze list although the register says it is. May F-1 and F-4 be fixed there as ordinary changes, or should it be added to the freeze first?   | Fix as ordinary changes, with independent review.              |
| 3   | Kalshi: the registry prohibits commercial use, the Compare page shows its prices. Which is correct?                                                                               | Yours and counsel's; until then the new labels exclude Kalshi. |
| 4   | Until a source is cleared for model use, comparison data stays out of every chat's model context. Accept that the chat-side benefit of market intelligence is limited until then? | Yes.                                                           |
| 5   | Approve an operator write-off for stuck simulated orders (EX-L).                                                                                                                  | Yes; without it the simulator can lock itself permanently.     |
| 6   | Simulated routing fills are not posted to the ledger.                                                                                                                             | Yes.                                                           |
| 7   | Show a risk summary on each user's paper portfolio (Phase C).                                                                                                                     | Yes, after you have used the operator version.                 |
| 8   | Are USD and USDC contracts "equivalent" for comparison?                                                                                                                           | Treat as equivalent with a visible note.                       |
| 9   | Migration 0092 for the simulated order log.                                                                                                                                       | Yes.                                                           |
| 10  | CI still runs no database test. Keep local database evidence mandatory for every phase.                                                                                           | Yes; adding a database to CI is a separate decision.           |

## 9. Order of work

1. F-2 (live trading check), alone.
2. Phase A for agent infrastructure and market intelligence (the others depend
   on them).
3. Phase A for portfolio intelligence and the simulator, including migration 0092.
4. Phase B, one capability at a time, each behind its switch: market
   intelligence, portfolio intelligence, simulator, then the assistant's move
   to the new loop.
5. Founder use of Phase B; then Phase C.

Each numbered step is its own pull request with independent verification, and
each switch is turned on only by the founder.

## 10. Not in this plan

Real external order execution; production seeding; Phase 5 geofencing
enforcement; a second model provider or failover; optimizer allocations (no
approved signal); mandates and delegated trading; any change to a frozen model
or to the Sports Agent's prompt and tool list.

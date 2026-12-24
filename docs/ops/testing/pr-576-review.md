# PR #576 review · 2026-12-23

Review of the four new directories and migration 0091 in PR #576, and the
production check of PR #577, for founder approval. Sections 1 to 7 are the
review as first written, before any fix. **Section 8 records the remediation
and its independent verification, section 9 the MG-6 correction, and section 10 the recovery drill
correction and the conditions for merging.** PR #576 is held: no automerge label, no
merge without the founder's explicit authorization.

## How the review was done

- Four independent reviewers, one per directory, read every file in full and
  ran their own reproduction scripts outside the repository. They changed
  nothing in the repository.
- "Reproduced" means the reviewer ran it. "Confirmed" means the author of this
  document also read the cited lines and agrees. "By reading" means nobody ran
  it.
- The top findings in each directory were confirmed against the code.
- None of the four directories is imported by any route, tool, chat, job or
  workflow. Every finding below is therefore **latent**: it cannot be reached
  in production today. Severity is "what happens if this is wired up as it
  stands".

## Summary

| Area                          | Critical | High | Medium | Low | Safe to merge as dormant code             | Safe to wire up as it stands |
| ----------------------------- | -------- | ---- | ------ | --- | ----------------------------------------- | ---------------------------- |
| Market intelligence           | 0        | 2    | 5      | 6   | Yes                                       | No                           |
| Portfolio intelligence        | 0        | 3    | 4      | 7   | Yes                                       | No                           |
| External execution simulation | 2        | 5    | 7      | 8   | Yes (simulation only, no path to a venue) | No                           |
| Agent infrastructure          | 0        | 3    | 7      | 5   | Yes                                       | No                           |
| Migration 0091                | 0        | 0    | 2      | 3   | Yes, with the notes below                 | n/a                          |

The recurring pattern across all four directories: the safety
property is real when the caller passes the committed inputs, and is defeated
when the caller passes something else. Each module trusts its caller more than
its header comment says.

## 1. Market intelligence · `server/src/lib/market-intel/`

48 tests pass. No critical finding.

| ID    | Severity | Where                                                         | What is wrong                                                                                                                                                                                                                                                                                                                                        | Recommended fix                                                                                                                                                                   | Evidence                                           |
| ----- | -------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| MI-1  | High     | `tool.ts:238`; contrast `tool.ts:190-192`                     | Reference prices pass through with no rights check. Contracts from a venue that was not asked for are dropped, but `references` are appended unfiltered, with price and time. `ReferenceInput.source` is free text, so there is no source to check. A restricted venue's last trade, or a sportsbook consensus, reaches the output.                  | Give `ReferenceInput` a registry source id; run the same display, commercial and inference check per reference; drop price and time when not usable; deny when the id is missing. | Reproduced, confirmed                              |
| MI-2  | High     | `venue-rights.ts:78`, `tool.ts:169-174`, `tool.ts:258-267`    | The model-provider rights check runs only if the caller sets `inferenceDestination`. `comparisonTool()` builds an assistant tool but neither requires nor defaults it, so the obvious wiring sends Polymarket books to the provider, against D-191. The central inference gate would catch it only when `INFERENCE_GATE=enforce`, and that is unset. | Make `inferenceDestination` required for `comparisonTool`. Add the tool to `TOOL_SOURCES` in the same change that allowlists it.                                                  | Reproduced, confirmed                              |
| MI-3  | Medium   | `compare.ts:235`, `:248`, `:307-310`, `:370`, `:380`          | A fee schedule with a missing, string or negative number gives a row marked `ok` whose net price is NaN or wrong, and it is ranked and can be named best.                                                                                                                                                                                            | In `fees()`, require every number finite and not negative, else `fees_unavailable`. Rank only finite net prices.                                                                  | Reproduced, confirmed (`!= null` lets NaN through) |
| MI-4  | Medium   | `tool.ts:262` against `compare.ts:391-397`                    | The tool description says a best price is named only when every book is fresh and complete. The code names one whenever two rows are `ok` and none is ambiguous; stale, restricted and partial rows are merely left out with `complete: false`.                                                                                                      | Founder's choice: return no best unless complete, or reword the description and rename the field.                                                                                 | Reproduced, confirmed                              |
| MI-5  | Medium   | `tool.ts:190-232`, `terms.ts:57-59`, `equivalence.ts:141-155` | Loaded contracts are never checked against the game and outcome asked for. Contracts for another game are labelled as the asked game. Two contracts with the teams swapped and no mapped outcome are called equivalent.                                                                                                                              | Mark as ambiguous any contract whose game or leg differs from the input. Require both specs' team keys to be known and equal.                                                     | Reproduced                                         |
| MI-6  | Medium   | `tool.ts:101-102`, `equivalence.ts:211`                       | A timestamp far out of range (for example nanoseconds) throws and loses the whole comparison.                                                                                                                                                                                                                                                        | Bound-check before `toISOString`; treat as missing.                                                                                                                               | Reproduced                                         |
| MI-7  | Medium   | `equivalence.ts:212-213`                                      | An expiry tolerance of NaN or Infinity makes every expiry match.                                                                                                                                                                                                                                                                                     | Reject a non-finite tolerance.                                                                                                                                                    | Reproduced                                         |
| MI-8  | Low      | `compare.ts:289-292`                                          | No sanity check on the book: crossed, unsorted, zero-size or negative-price books are scored `ok`.                                                                                                                                                                                                                                                   | Validate before walking the book.                                                                                                                                                 | Reproduced                                         |
| MI-9  | Low      | `tool.ts:46`                                                  | Very small sizes give a net price of 0 marked `ok`.                                                                                                                                                                                                                                                                                                  | Set a minimum size and step.                                                                                                                                                      | Reproduced                                         |
| MI-10 | Low      | `venue-rights.ts:59`                                          | Venue lookup reads the prototype chain (`constructor`). The real registries still deny it.                                                                                                                                                                                                                                                           | Use `Object.hasOwn` or a `Map`.                                                                                                                                                   | Reproduced                                         |
| MI-11 | Low      | `tool.ts:202`, `compare.ts:193-194`                           | The anchor is whatever the loader returns first, so the verdict depends on order.                                                                                                                                                                                                                                                                    | Choose the anchor deterministically; allow exactly one.                                                                                                                           | Reproduced                                         |
| MI-12 | Low      | `compare.ts:273-284`                                          | Staleness rests entirely on values the loader supplies (`staleMs: Infinity` accepts a 31-year-old book).                                                                                                                                                                                                                                             | Cap `staleMs`; bound the book's age.                                                                                                                                              | Reproduced                                         |
| MI-13 | Low      | `tool.ts` (`runComparison`)                                   | Loader errors propagate raw, message included; `now = NaN` throws in one path and not another.                                                                                                                                                                                                                                                       | Validate `now`; turn loader failure into a not-comparable result with a generic reason.                                                                                           | Reproduced                                         |

Found sound: side and sign of fills and fees; fees taken only from the costs
module at the schedule in force; unknown never treated as equivalent; rights
computed before the loader runs; strict input schema; no profit wording.

Test gaps: both "venues" share one synthetic spec; the rights-leak test matches
one literal price; nothing tests reference rights, bad fees, malformed books,
mismatched contracts, or the tool without an inference destination.

Not reviewable: no loader exists, and most of the remaining risk is in the
loader (book order, Kalshi side orientation, how staleness is derived).

## 2. Portfolio intelligence · `server/src/lib/portfolio-intel/`

46 tests pass. No critical finding. With the committed policy, settings and
eligibility list the optimizer returns "no action"; the reviewer found no way
to change that through the candidate alone.

| ID    | Severity | Where                                                                        | What is wrong                                                                                                                                                                                                                                                                                                                                                                              | Recommended fix                                                                                                                                                                            | Evidence               |
| ----- | -------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| PI-1  | High     | `optimizer.ts:210-234`, `optimizer.ts:112`                                   | The approved-signal gate is a name match on values the caller supplies: the eligibility list, signal name, version, decision time, segment and probabilities. It skips the integrity, vault-verdict, evidence and kickoff checks that `eligibleProbability` and `parseEligibility` apply. A hand-built list, or a past-dated candidate declaring "early", is allocated.                    | Export one entry point that reads eligibility, limits and settings itself. Derive the decision time from `asOf` and a kickoff on the event. Take probabilities from `eligibleProbability`. | Reproduced, confirmed  |
| PI-2  | High     | `optimizer.ts:253`, `change-analysis.ts:168-171`, `scenario-risk.ts:141-143` | Caller `risk` options are spread over the policy's percentile, so a caller can override it. With a 2% weekly budget ($200), `percentile: 5` or `simulations: 1` allocates $798.08 and still reports the budget as within limit. Latent because the committed policy has no weekly budget; it becomes a hard-limit breach the day the owner sets one.                                       | Take the percentile only from the policy. Floor simulations and the fallback correlation. Reject a percentile outside (0, 0.5]. Leave only the seed as an option.                          | Reproduced, confirmed  |
| PI-3  | High     | `context.ts:18-26`, `constraints.ts:92-134`                                  | `committedContext` returns raw settings and never applies `risk/responses.ts` `sizingWith`. The drawdown responses and loss-limit stops in policy v3 reach the optimizer only if a caller adds them. `hardLimits` also ignores the per-factor, per-signal, per-settlement-source and concentration limits (all null today). The header's "every limit … checked in one place" is not true. | Apply the active responses in the context. For any non-null policy limit the checker cannot evaluate, refuse instead of skipping.                                                          | By reading, confirmed  |
| PI-4  | Medium   | `optimizer.ts:512-518`                                                       | `capacityContracts: Infinity` loops without end, or throws out of the optimizer with the real costs module. Simulation and draw counts are unbounded.                                                                                                                                                                                                                                      | Require finite integer caps; catch cost errors; bound simulations and draws.                                                                                                               | Reproduced             |
| PI-5  | Medium   | `portfolio-view.ts:146-155`                                                  | A mark is applied by contract id alone. Another account's 1,000-contract position was valued with a mark built for 10 contracts and reported as reconciled. A duplicate balance doubles equity; a negative quantity is dropped silently.                                                                                                                                                   | Key marks by account and contract and require equal quantity; refuse duplicate accounts; warn on non-positive quantities.                                                                  | Reproduced             |
| PI-6  | Medium   | `dependency.ts:229-234`, `scenario-risk.ts:90-107`                           | A NaN correlation gives a "conservative" run with zero probability of loss and a positive bad week, with no flag.                                                                                                                                                                                                                                                                          | Validate every correlation is finite and in [−1, 1]; treat a NaN pivot as failure.                                                                                                         | Reproduced             |
| PI-7  | Medium   | `dependency.ts:157`, `scenario-risk.ts:179`                                  | The conservative fallback does nothing for draw positions, while the flag text says it assumes positions lose together.                                                                                                                                                                                                                                                                    | State that no adverse assumption is applied, or carry them at a stressed bound.                                                                                                            | Reproduced             |
| PI-8  | Low      | `optimizer.ts:451-452`                                                       | Stake understated against cash cost by up to about 4 cents at large sizes. No limit breach produced.                                                                                                                                                                                                                                                                                       | Round stake up from quantity × price plus costs.                                                                                                                                           | Reproduced             |
| PI-9  | Low      | `constraints.ts:50,64`, `optimizer.ts:479-492`                               | Malformed inputs loosen limits: a negative existing cost raises the room; a NaN venue cap is ignored; a null team key skips the per-team limit.                                                                                                                                                                                                                                            | Validate up front and refuse.                                                                                                                                                              | Reproduced (first two) |
| PI-10 | Low      | `optimizer.ts:390`, `dependency.ts:111`                                      | Duplicate event ids are read first-match in one place and last-match in another.                                                                                                                                                                                                                                                                                                           | Refuse duplicate ids.                                                                                                                                                                      | Reproduced             |
| PI-11 | Low      | `dependency.ts:38`, `change-analysis.ts:154`, `:269`                         | Smaller edge cases: an outcome named `constructor`; the draws stress matches lower-case only; duplicate additions accepted.                                                                                                                                                                                                                                                                | `Object.hasOwn`; case-insensitive match; refuse duplicates.                                                                                                                                | Reproduced             |
| PI-12 | Low      | `optimizer.ts:542-549`                                                       | Scale-back rechecks limits but not the Kelly and positive-value tests.                                                                                                                                                                                                                                                                                                                     | Re-run both at the reduced size.                                                                                                                                                           | By reading             |
| PI-13 | Low      | several                                                                      | Sorting uses `localeCompare`, so "identical on every machine" is not guaranteed.                                                                                                                                                                                                                                                                                                           | Use plain comparison.                                                                                                                                                                      | Shown                  |
| PI-14 | Low      | `optimizer.ts:452`                                                           | `feesUsd` includes delay and other costs, so it can overstate fees.                                                                                                                                                                                                                                                                                                                        | Report fees separately.                                                                                                                                                                    | By reading             |

Found sound: the search only keeps sizes that passed every test; limit
arithmetic; the Kelly formula; the copula; payout math; exact bigint sums;
account separation; determinism.

Test gaps: the property test's weekly-budget check reuses the same `risk`
options, so it cannot see PI-2; no NO sides, draws or fitted models go through
the optimizer; drawdown responses, kickoff times and bad inputs are untested.
The "nothing can be executed" test is a key-name pattern, not a control.

## 3. External execution simulation · `server/src/lib/external-exec-sim/`

58 tests pass. **No path to a real venue exists**: no network, environment,
credential, signing, wallet or native-execution import, directly or
transitively. The two critical findings are breaches of the executor's own
stated guarantees inside the simulation, not real-money exposure.

| ID    | Severity | Where                                                      | What is wrong                                                                                                                                                                                                                                                                                                                                                                                                       | Recommended fix                                                                                                                 | Evidence                                |
| ----- | -------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| EX-1  | Critical | `executor.ts:376-383`, `:135-141`; `order-log.ts:167`      | A repeat of an existing key skips every pre-send check (stop aside): limits, eligibility and allowlist run only for a new key. An order that failed to place can be resubmitted past an open-order limit of 1 and for a user now marked not eligible. The intent is also stored by reference, so changing its quantity after an outage sent 5,000 contracts against a $500 limit and rewrote the "append-only" log. | Re-run all of `#refusal` before every send. Compare or refuse on `userEligible`. Deep-copy or freeze the intent when recording. | Reproduced, confirmed                   |
| EX-2  | Critical | `executor.ts:363-371`                                      | Position is counted from recorded fills only. If the fill feed is unread, a filled order counts as zero and a second order breaches the position limit (20 held against a limit of 10).                                                                                                                                                                                                                             | Count the larger of recorded and venue-reported fills; treat the order's quantity as exposure until fills reconcile.            | Reproduced                              |
| EX-3  | High     | `sim-venue.ts:101-109`, `:152`; `executor.ts:157-165`      | The "only simulated venues" guard is defeatable three ways (patching a method, subclassing, swapping the prototype). Not a path to a real venue today, but it is the only runtime barrier if an adapter is ever written, and the header's claim is false.                                                                                                                                                           | Return a frozen object of closures, or hold a capability in module scope.                                                       | Reproduced                              |
| EX-4  | High     | `executor.ts:477-482`                                      | A cancel on an order of unknown fate is dropped without a record; the order then rests indefinitely.                                                                                                                                                                                                                                                                                                                | Record `cancel_requested` before any venue call.                                                                                | Reproduced                              |
| EX-5  | High     | `executor.ts:316-318`, `:569-571`, `:541`                  | Emergency stop and reconcile ignore an open venue order whose key has a finished local order. The stop reports nothing open while one order rests. No executor-only sequence creates the duplicate in this simulator, so this is defence in depth.                                                                                                                                                                  | Cancel or flag every open venue order unless the local order under that key is open with the same venue id.                     | Reproduced with a hand-placed duplicate |
| EX-6  | High     | `executor.ts:194-196`                                      | `state()` returns the live state, so `stopped` can be cleared and trading resumed, against "there is no resume in this module".                                                                                                                                                                                                                                                                                     | Return a copy or a read-only view.                                                                                              | Reproduced, confirmed                   |
| EX-7  | High     | `executor.ts:340-341`, `router.ts:310-312`                 | Eligibility is truthiness, not "exactly true": the string `"false"` is accepted, in both the executor and the router.                                                                                                                                                                                                                                                                                               | `if (x !== true) refuse`.                                                                                                       | Reproduced, confirmed                   |
| EX-8  | Medium   | `executor.ts:428`, `:455-474`; `order-log.ts:247-252`      | A late submit acknowledgement overwrites newer, even confirmed, state. Conservative direction; the next reconcile corrects it.                                                                                                                                                                                                                                                                                      | Never let an unconfirmed answer replace a finished or confirmed status.                                                         | Reproduced                              |
| EX-9  | Medium   | `executor.ts:428`, `:446-452`                              | An order found under the key is adopted without checking it is the same order (a sell 50 adopted as a buy 10).                                                                                                                                                                                                                                                                                                      | Verify parameters on adopt; block on mismatch.                                                                                  | Reproduced                              |
| EX-10 | Medium   | `executor.ts:481`                                          | Cancelling a not-yet-placed order does nothing, and a later resubmit places it.                                                                                                                                                                                                                                                                                                                                     | Record it as abandoned.                                                                                                         | Reproduced                              |
| EX-11 | Medium   | `executor.ts:262-264`                                      | Two concurrent submits with one key and different intents: the second silently gets the first's result.                                                                                                                                                                                                                                                                                                             | Compare intents before returning the in-flight promise.                                                                         | Reproduced                              |
| EX-12 | Medium   | `router.ts:314-321`, `:348-353`; `executor.ts:352`, `:414` | NaN for `now`, the maximum quote age or a quote's expiry disables the time checks; an order then never expires.                                                                                                                                                                                                                                                                                                     | Require finite times everywhere.                                                                                                | Reproduced                              |
| EX-13 | Medium   | `router.ts:375`                                            | A zero-quantity top level becomes the slippage reference, giving "no liquidity" when there is some.                                                                                                                                                                                                                                                                                                                 | Filter out zero quantity.                                                                                                       | Reproduced                              |
| EX-14 | Medium   | `sim-venue.ts:226-234`; `executor.ts:404-408`, `:553`      | The simulator cannot produce "timed out, look-up says absent, order lands afterwards", the classic cause of duplicate orders. The retry rule is unsafe against it on a venue without unique client ids, and the property test's "one order per key" result says nothing about it.                                                                                                                                   | Add a delayed-apply fault. Require unique client ids before any re-send.                                                        | By construction                         |
| EX-15 | Low      | `router.ts:235-237`                                        | A negative free position throws, against "invalid requests are a no-trade, not an exception".                                                                                                                                                                                                                                                                                                                       | Validate inputs.                                                                                                                | Reproduced                              |
| EX-16 | Low      | `sim-venue.ts:316-320`, `:444`                             | The simulated venue can go cash-negative with a maker fee (none in the reviewed schedule).                                                                                                                                                                                                                                                                                                                          | Reserve maker fees.                                                                                                             | Reproduced                              |
| EX-17 | Low      | `executor.ts:300-325`, `:522+`                             | One thrown error aborts the stop loop and leaves later orders uncancelled and unreported.                                                                                                                                                                                                                                                                                                                           | Catch per order; report as unconfirmed.                                                                                         | By reading                              |
| EX-18 | Low      | `executor.ts:380-382`                                      | `accepted: true` is returned for an order that will never be sent.                                                                                                                                                                                                                                                                                                                                                  | Return a distinct status.                                                                                                       | By reading                              |
| EX-19 | Low      | `executor.ts:305`, `:541`                                  | After a restart with a stop in the log, a pending order is skipped by stop and reconcile and stays pending.                                                                                                                                                                                                                                                                                                         | Abandon pending orders on stop.                                                                                                 | By reading                              |
| EX-20 | Low      | `executor.ts` (constructor)                                | Settings are unvalidated: zero attempts leaves an order pending for ever; a NaN open-order limit disables it.                                                                                                                                                                                                                                                                                                       | Validate on construction.                                                                                                       | By reading                              |
| EX-21 | Low      | `executor.ts:491-520`                                      | Concurrent fill pulls can move the cursor backwards. No fill is lost or double-counted.                                                                                                                                                                                                                                                                                                                             | Serialize pulls per venue.                                                                                                      | By reading                              |
| EX-22 | Low      | `sim-venue.ts:122-129`, `:216`, `:386-389`                 | Shared level objects; a negative partial-fill fault adds depth. Test controls only.                                                                                                                                                                                                                                                                                                                                 | Copy levels; validate faults.                                                                                                   | By reading                              |

Found sound: isolation (the import closure reaches only this directory, the
pure fee and unit modules, `node:fs` in the schedule reader and
`node:assert`); no executor-only sequence gives two venue orders per key, a
double-counted or lost fill, or a fill above the request; venue matching; the
router's validity invariants over 3,000 randomized cases.

Test gaps: the property test is fully sequential with loose limits and always
eligible, so EX-1, EX-2, EX-8 and EX-11 are invisible to it. The isolation
test is a tripwire against accidents (it misses `require`, computed imports
and `globalThis["fetch"]`), not a barrier.

## 4. Agent infrastructure · `server/src/lib/agent-infra/`

98 tests pass. The code reads no environment, opens no network and builds no
provider client, so merging it dormant sends nothing anywhere.

| ID    | Severity                                                | Where                                                                                        | What is wrong                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Recommended fix                                                                                                                                                                                                                                               | Evidence               |
| ----- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| AI-1  | High (Critical once any adapter makes its own call ids) | `tool-loop.ts:194`, `:209-211`; `provider.ts:145-151`; with `inference-gate/gate.ts:141-156` | The rights gate maps a tool result to a tool by call id, last write wins, and `runTurn` never checks ids are unique. Two calls sharing one id (a restricted tool and an own-records tool) make the gate read both results as own records, so the restricted result reached the provider in enforce mode with nothing withheld. Anthropic issues unique ids, so this needs an adapter that generates its own. An adapter returning the same id every time passes all nine conformance checks. | In `runTurn`, reject any response whose call ids are empty, duplicated or already used this turn. Add a two-call conformance check. Harden `gate.ts` separately (a frozen path; needs approval). Carry provenance on the tool definition, not the name alone. | Reproduced             |
| AI-2  | High                                                    | `gated-model.ts:152-173`                                                                     | `syntheticOnlyModel` skips all rights screening and its only guard is `inMemoryFake === true`, which any object can set. It is exported from production source. A plain object with the flag received a restricted tool result verbatim. The only test checks an object without the flag.                                                                                                                                                                                                    | Move it to a test-only file, or check membership in a module-private `WeakSet` that only the fakes can add to.                                                                                                                                                | Reproduced, confirmed  |
| AI-3  | High                                                    | `tool-loop.ts:90-91`, used at `:197` and `workflow.ts:221`                                   | The number check counts the model's own tool inputs as evidence. Production passes tool outputs only. A model that puts "87.5%" in a search query may then state it as fact, and "$9,999 expected profit" passed after a failed call with 9999 in its input.                                                                                                                                                                                                                                 | Use outputs only, and exclude error entries that echo the input.                                                                                                                                                                                              | Reproduced, confirmed  |
| AI-4  | Medium                                                  | `workflow.ts:142-155`, `:213-222`; part inherited from `assistant/faithful.ts`               | The workflow validator has broad false negatives: sign is ignored ("up $0.20" against −0.2), small integers match almost anything, "$250k" and number words are unchecked, step claims are easy to evade and also misfire on negations, wrong names pass.                                                                                                                                                                                                                                    | Do not present it as proof an explanation is true. Compare signed values, require matching units, treat suffixes as unsupported, derive "what ran" from the trace.                                                                                            | Reproduced             |
| AI-5  | Medium                                                  | `tool-loop.ts:125-166`, `:169-213`                                                           | Action tools run from model output with no execution gate; they can run again on the rewrite pass (a second paper order was placed); and when the answer is withheld the user is not told an order was placed.                                                                                                                                                                                                                                                                               | Offer no action tools on the rewrite pass; require the existing execution gate; always report completed actions.                                                                                                                                              | Reproduced             |
| AI-6  | Medium                                                  | `tool-loop.ts:31`, `:155`, `:163`                                                            | The untrusted-data wrapper is opt-in per tool; production wraps by default. An error thrown by an "own" tool reaches the model unwrapped, instruction text included.                                                                                                                                                                                                                                                                                                                         | Call the production boundary function, or default to external; always wrap errors.                                                                                                                                                                            | Partly reproduced      |
| AI-7  | Medium                                                  | `delegation-sim.ts:144`, `:240`, `:306`; two in existing `trade-simulation.ts:175-193`       | Delegation caps and the clock fail open on NaN: a NaN total cap, daily cap or per-trade limit executes; a NaN clock advance means the confirmation never expires.                                                                                                                                                                                                                                                                                                                            | Validate finite inputs; write comparisons as `!(x <= cap)`. The existing production NaN handling deserves its own fix.                                                                                                                                        | Reproduced             |
| AI-8  | Medium                                                  | `delegation-sim.ts:228`, `:240`, `:260-263`, `:332`                                          | Cap accounting is check-then-record with no reservation: two concurrent runs each spent $20 against a $20 cap. The harness is sequential, so it does not show a real executor built this way would be safe.                                                                                                                                                                                                                                                                                  | State the limit in the header; add reserve-then-commit if this becomes a design reference.                                                                                                                                                                    | Reproduced             |
| AI-9  | Medium/Low                                              | `delegation-sim.ts:177`, `:245-251`, `:292-299`, `:330`                                      | Misleading outcomes: policy refusals are reported as price drift needing a requote; `send` and posting are simulated as market buys; consent start time is never read; the daily cap never resets; a zero price crashes the run; tiny rounding slips past a limit.                                                                                                                                                                                                                           | Separate refusal reasons; validate prices; model the day boundary.                                                                                                                                                                                            | Reproduced             |
| AI-10 | Medium/Low                                              | `tool-loop.ts:202-205` and the gate's design                                                 | Screening gaps that matter once a second destination is approved: tool inputs and the rewrite message (which quotes the previous answer) are not screened, so on failover a second provider could receive text derived from data it is not cleared for. Destination approval is a plain caller array. Not reproducible today: no third-party tool is authorized for any destination.                                                                                                         | Do not quote answer text in the rewrite message; pin a turn to one destination; make approval a registry lookup.                                                                                                                                              | By reading             |
| AI-11 | Low                                                     | `provider.ts:125-138`; `gated-model.ts:128-133`                                              | Failure classifier gaps: string status codes, aborts and timeouts fall to "unknown" (no failover); 401 and 403 are labelled invalid request; the raw error is discarded with no log.                                                                                                                                                                                                                                                                                                         | Extend the classifier; log a redacted diagnostic.                                                                                                                                                                                                             | Reproduced             |
| AI-12 | Low                                                     | `conformance.ts:184`, `:196-198`                                                             | Conformance checks that cannot fail: the secret check stringifies an `Error` to `{}`; no check for refusal or max-token stops or multi-call ids.                                                                                                                                                                                                                                                                                                                                             | Check `message` and `cause` text; add the missing behaviours.                                                                                                                                                                                                 | Reproduced             |
| AI-13 | Low                                                     | `tool-loop.ts:97`, `:161`                                                                    | A tool returning a bigint crashes the turn after the tool has run; a truncated answer (`max_tokens`) is accepted as complete; duplicate tool names shadow silently.                                                                                                                                                                                                                                                                                                                          | Serialize bigint; treat truncation as not answered; refuse duplicates.                                                                                                                                                                                        | Reproduced (first two) |
| AI-14 | Low                                                     | `budget-alert.ts`                                                                            | Float boundaries miss thresholds (2.4 of 3 is not "80%"); a noisy projection one minute into a period; unvalidated thresholds and clock.                                                                                                                                                                                                                                                                                                                                                     | Integer cents or an epsilon; validate; minimum elapsed time.                                                                                                                                                                                                  | Reproduced             |
| AI-15 | Low                                                     | `assistant/faithful.ts:25` (existing code)                                                   | Quadratic regex time on long dotted text (449 ms at 32k characters); bounded in `runTurn`, not in `validateWorkflow`.                                                                                                                                                                                                                                                                                                                                                                        | Cap input length.                                                                                                                                                                                                                                             | Reproduced             |

Found sound: the gated model always screens in enforce mode, checks
destination approval first and hands the provider the screened request; every
round and every failover candidate is re-screened; defaults refuse; errors
shown to the user are fixed strings; loops are bounded. For valid finite
inputs the reviewer found no delegation sequence that executes after
revocation, kill, a stale quote, a missing or reused confirmation, or over a
cap, and the property test killed 11 of 11 seeded mutants.

Test gaps: nearly every tool-loop and workflow test runs through the
unscreened `syntheticOnlyModel`; the fakes always emit unique ids; nothing
tests non-finite numbers, action tools on the rewrite pass, or truncated
answers.

Not reviewable: no real provider adapter exists in the PR.

## 5. Migration 0091 · `server/drizzle/migrations/0091_history_availability.sql`

What it does: adds a nullable `available_at` to `event_revisions` and
`event_line_history` (default set in a second statement, so existing rows stay
NULL and no table is rewritten); adds `content_hash` to `event_line_history`;
replaces the unique index on opening lines with one that includes the league;
adds a trigger refusing UPDATE and DELETE on `event_line_history`.

Tested on a throwaway Postgres migrated through 0091 (92 migrations): applied
cleanly; all 96 database-backed tests pass; every statement is idempotent
(`IF NOT EXISTS`, `OR REPLACE`, `DROP … IF EXISTS`).

| ID   | Severity | What                                                                                                                                                                                                                                                                                                                   | Recommended action                                                                                                                                                         |
| ---- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MG-1 | Medium   | The new unique index is built without `CONCURRENTLY`, inside the migration transaction that runs during the production build. Writes to `event_line_history` wait while it builds. The production row count was not available to this review.                                                                          | Before merging, read the row count (read-only). A table in the tens of thousands builds in well under a second; a much larger one argues for merging outside game windows. |
| MG-2 | Medium   | The trigger makes `event_line_history` append-only for good. No code updates or deletes that table today (search of source, scripts and workflows found none), but any future correction or duplicate-removal job will be refused. No documented procedure exists for an authorised correction.                        | Accept as intended, and add a short runbook entry: who may disable the trigger, how, and how it is recorded.                                                               |
| MG-3 | Low      | Rows written before the migration keep `available_at` NULL, and the as-of readers (`history-at.ts:18`, `:47`) exclude NULL. History recorded before the merge is therefore invisible to as-of reads. Conservative and deliberate (no invented availability times), and nothing outside tests calls those readers.      | Accept; state it wherever the as-of readers are first used.                                                                                                                |
| MG-4 | Low      | The new index is weaker than the old (it adds the league), so it cannot fail on data the old index accepted. After the merge, two leagues may hold the same provider event id; the old index can then no longer be recreated.                                                                                          | See recovery below.                                                                                                                                                        |
| MG-5 | Low      | Deploy window: the migration runs before the new build goes live, so the currently deployed code runs against the new schema for a short time. Its insert is `onConflictDoNothing()` with no named target and omits the new columns, so it keeps working: the default fills `available_at`, `content_hash` stays NULL. | None needed.                                                                                                                                                               |

### Recovery

There is no down migration in the repository (none of the 92 has one). This
script was run on the throwaway database inside a transaction and rolled back;
it restored the 0090 shape:

```sql
BEGIN;
DROP TRIGGER IF EXISTS event_line_history_immutable ON event_line_history;
DROP FUNCTION IF EXISTS mantua_refuse_line_history_mutation();
CREATE UNIQUE INDEX IF NOT EXISTS event_line_history_open_uq
  ON event_line_history (provider, provider_event_id, book) WHERE kind = 'open';
DROP INDEX IF EXISTS event_line_history_league_open_uq;
ALTER TABLE event_line_history DROP COLUMN IF EXISTS content_hash,
  DROP COLUMN IF EXISTS available_at;
ALTER TABLE event_revisions DROP COLUMN IF EXISTS available_at;
COMMIT;
```

Caveats: dropping the columns discards the availability times and hashes
recorded since the merge; the third statement fails if two leagues have shared
a provider event id since (MG-4), in which case leave the new index in place.
The simpler recovery is to **revert the code and leave the schema**: the old
code runs correctly against the new schema (MG-5), so a code revert needs no
schema change at all. The drizzle journal row for 0091 would need removing only
if the schema itself is rolled back.

## 6. Production check of PR #577 (migration 0090, age attestation)

| Check                                    | Result                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Merge                                    | 17:33:23Z, commit `cf138191`; its six PR checks passed                                                                   |
| Production build log                     | `drizzle-kit migrate` reported "migrations applied successfully!" at 17:34:22Z; deployment Ready                         |
| `GET /api/health` on www.mantua.ai       | 200, `status: ok`, `env: production`                                                                                     |
| `GET /api/eligibility`                   | 401 (route exists, sign-in required)                                                                                     |
| `GET /api/ops/eligibility/jurisdictions` | 401 (route exists, operator key required)                                                                                |
| Unknown route                            | 404 (so the two above are real routes)                                                                                   |
| Main CI on `cf138191`                    | CI (typecheck + lint + test), browser e2e, mobile e2e, CSP e2e, auto-merge, combos, vercel-production-guard: all success |
| Direct read of the three tables          | See "Open items"                                                                                                         |

Age attestation: on the merged code the server tests (34) and client tests (6)
pass. The gate asks any signed-in user with no confirmed attestation, so an
existing user is asked at next sign-in by the same path as a new one. The
browser test covers a new account, a confirmed account not asked again, the
under-age block, the Terms round trip and a failed read not counting as a pass.
There is no test dedicated to an account that existed before the migration,
and no signed-in walkthrough was done in production (it would mean making an
age declaration on a real account). Per #577's own document, other API routes
do not yet require the attestation.

## 7. Open items

- **Direct read of production: done 2026-12-23**, one read-only SELECT in the
  Neon console on the production branch (`neon-almond-candle` / `main`, the
  project linked to test-mantua, showing commit `cf138191`):
  - `age_attestation_events`, `eligibility_decisions` and
    `jurisdiction_policies` all exist.
  - 91 migrations are recorded, so 0090 is applied and 0091 is not.
  - Rows: 1 attestation, 1 eligibility decision, 0 jurisdiction policies (a
    jurisdiction with no row is treated as unreviewed, by design).
  - For MG-1: `event_line_history` holds 2,517 rows (728 kB), so the index
    build is momentary. No existing rows would violate the new unique index.
- Signed-in walkthrough of the age gate in production: the founder's to do.
- At the time this section was written no finding had been fixed; see
  section 8.

## 8. Remediation · 2026-12-23

Authorized by the founder for the existing findings only (no merge, no
deployment, no new capability). Everything below is in the four directories
and two documents; no file outside them was edited, no frozen path was
touched, and nothing is wired to any route, tool, chat, job or workflow.

### How it was done

- One fixing agent per directory. A **different** agent then tried to break
  each directory's fixes: it read the diff, ran the original triggers, wrote
  its own attacks, ran the new regression tests against the old code, and
  reverted fixes one at a time in scratch copies to prove each test catches its
  bug. Where it found a gap the fix went back and was verified again.
- Verification rounds: market intelligence 2, portfolio intelligence 2,
  external execution simulation 2, agent infrastructure 3.
- "Verified" below is the independent verifier's verdict, not the fixer's.

### Totals

| Area                          | Findings | Fixed | Fixed in part | Accepted residual | Tests before → after |
| ----------------------------- | -------- | ----- | ------------- | ----------------- | -------------------- |
| Market intelligence           | 13       | 13    | 0             | 0                 | 48 → 79              |
| Portfolio intelligence        | 14       | 14    | 0             | 3 (R2, R4, R5)    | 46 → 67              |
| External execution simulation | 22       | 22    | 0             | 1 (liveness)      | 58 → 95              |
| Agent infrastructure          | 15       | 13    | 2             | see below         | 98 → 145             |

Both Critical findings and all thirteen High findings are fixed, each with a
regression test that fails on the reviewed code.

### Critical and High findings

Test files: market intelligence in `tool.test.ts`, `compare.test.ts`,
`venue-rights.test.ts`, `equivalence.test.ts`; portfolio in
`review-fixes.test.ts`; execution simulation and agent infrastructure each in
their own `review-576.test.ts`. Every test name starts with the finding id.

| ID   | Severity | Remediation                                                                                                                                                                                                                                                                                                                          | Regression test evidence                                                                              | Independent verification                                                                             |
| ---- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| EX-1 | Critical | Every check (stop, eligibility exactly true on this call, allowlist, expiry, all limits) runs immediately before every send, first or resumed. The intent is read once per field into primitives, copied and frozen; logged events are frozen deep copies; a log holding an invalid intent is refused.                               | Three EX-1 tests plus two "EX-1 residual" tests; all fail on old code; property test now fails on old | Verified (round 2): Proxy, getter and seed-log attacks all fail; 5,500 further randomized runs clean |
| EX-2 | Critical | The position limit counts recorded fills plus everything each buy may still add; an order counts in full until it is finished and its fill count is exact.                                                                                                                                                                           | Two EX-2 tests; property test with unread fill feed                                                   | Verified: 0 breaches in 13,500 randomized concurrent runs; the same search breaks the old code       |
| EX-3 | High     | A simulated venue is a frozen object of closures over an unexported class, registered only inside the factory.                                                                                                                                                                                                                       | EX-3 test (patch, subclass, prototype swap, copy, Proxy)                                              | Verified. Stated limit: a patched global `WeakSet.prototype.has`                                     |
| EX-4 | High     | `cancel_requested` is logged before any venue call and carried out when the order is found, including after a restart.                                                                                                                                                                                                               | Two EX-4 tests                                                                                        | Verified                                                                                             |
| EX-5 | High     | Stop cancels, and reconcile flags, every open venue order not matched by an open local order with the same venue id.                                                                                                                                                                                                                 | Two EX-5 tests                                                                                        | Verified                                                                                             |
| EX-6 | High     | `state()` and `blocked()` return copies; limits frozen at construction; the stop reason stored as text.                                                                                                                                                                                                                              | EX-6 test and "EX-6 residual"                                                                         | Verified                                                                                             |
| EX-7 | High     | Eligibility is `=== true` in the executor (first send, resume, in-flight) and the router.                                                                                                                                                                                                                                            | EX-7 test                                                                                             | Verified                                                                                             |
| MI-1 | High     | Every reference carries a registry source id and goes through the same display, commercial and provider check as a venue; a missing, unknown or unusable id shows no price, no time and no source text.                                                                                                                              | MI-1 tests in three files, R1 tests                                                                   | Verified (round 2), nine mutations caught                                                            |
| MI-2 | High     | The provider destination is required; leaving it out denies everything and the loader is not called. `comparisonTool` cannot be built without one, snapshots and freezes its inputs, and accepts no rights override.                                                                                                                 | MI-2 tests, R2, R3, R4 tests                                                                          | Verified (round 2)                                                                                   |
| PI-1 | High     | One public entry point that reads eligibility, limits and settings itself; the decision time comes from as-of and kickoff; probabilities come only from the eligibility module's loader. Injectable forms run only on objects registered by the test kit; an import scan fails if production code reaches them. No environment read. | Six PI-1 tests and two "PI-1 (R1)" tests                                                              | Verified with accepted residual R2                                                                   |
| PI-2 | High     | The percentile comes only from the policy (optimizer and change analysis); simulations and the fallback correlation are floored; a percentile outside (0, 0.5] is refused.                                                                                                                                                           | Two PI-2 tests; the $200 table gives $198.32 for every option                                         | Verified with accepted residual R4                                                                   |
| PI-3 | High     | The context applies the active risk responses and refuses without them; any non-null policy limit the checker does not evaluate is a refusal; the committed policy still gives "no action".                                                                                                                                          | Two PI-3 tests                                                                                        | Verified with accepted residual R5                                                                   |
| AI-1 | High     | The model's response is copied once into plain data before the id check; empty, duplicate or reused call ids end the turn before any tool runs; the gated model refuses ambiguous `tool_use` and `tool_result` ids and screens each candidate from its own clone; conformance fails an adapter that repeats ids.                     | Twelve AI-1 tests                                                                                     | Verified (round 3)                                                                                   |
| AI-2 | High     | `syntheticOnlyModel` accepts only objects in a module-private set that the fake constructors fill; lists are copied and re-checked at send time.                                                                                                                                                                                     | Two AI-2 tests                                                                                        | Verified (round 2)                                                                                   |
| AI-3 | High     | Evidence for the number check is successful tool outputs only.                                                                                                                                                                                                                                                                       | Three AI-3 tests                                                                                      | Verified (round 1)                                                                                   |

### Medium and Low findings: disposition

All were evaluated. Unless listed here, a finding is **fixed with a test and
verified**: MI-3 to MI-13; PI-4 to PI-14; EX-8 to EX-22; AI-5 to AI-9 and
AI-11 to AI-15.

| ID          | Disposition                                                                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MI-4        | Fixed with the conservative option: no best price is named unless every asked venue is usable. Under today's registries (Kalshi restricted) a two-venue comparison therefore never names a best.                                 |
| MI-12       | Fixed: staleness capped at five minutes and a book timestamped after as-of is not usable. The age of a venue's own timestamp is not otherwise bounded (a quiet book is legitimately old); that belongs to the loader.            |
| PI-7        | Fixed by stating that no adverse assumption is applied to draw positions, not by a stressed bound.                                                                                                                               |
| AI-4        | Fixed in part: sign, scaled numbers, amounts in words and wrong names are now caught, and the header says a pass is not proof. Still unchecked: "minus $0.20"-style phrasings, number words under twenty, paraphrased claims.    |
| AI-10       | Fixed: the rewrite quotes nothing and a turn stays with one destination; in A8, tool inputs and thinking after a restricted result are withheld and only the registry approves a destination. A made-up tool name is still sent. |
| AI-15       | Mitigated here by a 12,000-character cap; the regex itself is in existing code outside the directory.                                                                                                                            |
| EX-14       | Fixed: the simulator can now produce a late-landing order, and a key is re-sent after "absent" only on a venue with unique client ids.                                                                                           |
| MG-1        | Closed by measurement: the production table holds 2,517 rows (728 kB) and no row violates the new index.                                                                                                                         |
| MG-2        | Closed: `docs/ops/line-history-corrections.md` (see below).                                                                                                                                                                      |
| MG-3 – MG-5 | Accepted as written.                                                                                                                                                                                                             |

### Accepted residuals and follow-ups (founder's decision)

None is reachable today. Each must be closed before the module concerned is
wired to anything; closing them needs changes that were outside this
authorization.

| Ref  | What remains                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Why not fixed now                                                                                                                                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R2   | Fixed in A5: the forecast, kickoff and costs are read from stored data and the time is the server's clock; a caller cannot give them. Was: Portfolio: once any signal is approved, the forecast loader, as-of, kickoff and costs are still the caller's.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Needs a stored-forecast and kickoff reader (new wiring).                                                                                                                                                                                                                   |
| R4   | Fixed in A5: only stored models are used. The stored NFL model has zero correlation, so it adds no conservative uplift. Was: Portfolio: caller-supplied correlation models can skip the conservative floor; this already affects the risk figures the analysis reports.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Needs a stored-model reader.                                                                                                                                                                                                                                               |
| R5   | Fixed in A5: a state that cannot be read or trusted is "unknown" and refuses. A run's own time is still trusted (`ledger/reconcile-run.ts`); close that before any live account reader. Was: Portfolio: an empty list of risk responses cannot be told apart from "none active".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Needs a database reader for the account's risk state.                                                                                                                                                                                                                      |
| EX-L | Execution simulation: an order whose send timed out and never landed consumed its limits for good. Item A7 adds an operator write-off (`Executor.writeOff`), simulation only: it is allowed once the venue, asked on that call, does not hold the order and two landing windows have passed since its last attempt, by the executor's clock and by the log's own. The window is logged with each attempt and the longest counts. It releases the limits once and is refused while the order is open, in flight or cannot be looked up. An order that lands later is recorded, counted again and reported (`landed_after_write_off`). Fills whose records cannot be read are not released: the operator accepts their exact number as a buy at the worst case. The review of A7 found that a second attempt known not to have been sent also cleared the doubt about a first one without a logged outcome, which released its limits while it could still land; A7 fixes this. The same fault is on main since A6, where nothing uses the module. | Code and tests only: no route or tool calls it. `writeOff` trusts the operator name it is given. The landing window is an assumption, not a venue's promise. A route must use `requireOpsAuth` and pass its operator. An order stays held while its venue cannot be asked. |
| F-1  | Fixed in A3: a result is attributed only to a single call with its id in the assistant turn just before it. Attribution is still by tool name. Was: `inference-gate/gate.ts` still attributes results by call id (last write wins) and by tool name alone. Its callers in agent infrastructure now refuse ambiguous ids before it is reached.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Frozen path.                                                                                                                                                                                                                                                               |
| F-2  | `agent/trade-simulation.ts:175-193` lets a NaN cap or limit through. The delegation simulator refuses such inputs first. **This is existing production code.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Outside the directory.                                                                                                                                                                                                                                                     |
| F-3  | `assistant/faithful.ts` ignores sign, matches small integers loosely and has a quadratic regex. **Existing production code.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Outside the directory.                                                                                                                                                                                                                                                     |
| F-4  | Fixed in A3: the tool is classified; it stays unlisted. Was: Market intelligence: `compare_venue_prices` must be added to `TOOL_SOURCES` in the same change that ever allowlists the tool.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Frozen directory; not needed while the tool is unlisted.                                                                                                                                                                                                                   |
| F-5  | Fixed in A8: the provenance table alone says what own records are; an action runs only on exactly `true` from `authorizeAction`, on the frozen input it saw, and refusals are in the result. A tool is still known by its name and states its own `kind`. Actions in a response that is not used are listed as refused too.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No execution gate is connected yet (Phase B). Its approvals must be single-use; the loop cannot check.                                                                                                                                                                     |
| EX-R | Fixed in A6: every field of every event kind is read once, checked and copied; a malformed, missing or extra field, an unknown kind, a second intent under one key or a second baseline refuses the log. The order of events is not validated. Was: a seed log could share non-intent fields (a stop reason, a fill quantity) by reference.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Fixed.                                                                                                                                                                                                                                                                     |
| MG-6 | New finding (Medium), found while testing the correction procedure: TRUNCATE was not refused on `event_line_history`. **Fixed on 2026-12-23 under a separate authorization; see section 9.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Fixed.                                                                                                                                                                                                                                                                     |

### Behaviour and interface changes inside the four directories

No caller exists outside them, so nothing else changed.

- Market intelligence: `inferenceDestination` is required; references need a
  `sourceId`; minimum size 0.01; staleness capped at 300,000 ms; a locked book
  counts as crossed. These four numbers are conservative choices by the fixer.
- Portfolio: `optimizeAllocation` and `probabilitySensitivity` are async and
  take a request, not injected limits; `analyzeChange` takes `asOf`;
  `feesUsd` is fees only, with `otherCostsUsd` beside it.
- Execution simulation: a venue is an interface, not a class; the adapter
  declares `uniqueClientOrderIds`; an abandoned order returns
  `accepted: false`; new discrepancy codes `venue_order_mismatch` and
  `may_still_land`; a simulator-only `delayed_apply` fault.
- Agent infrastructure: action tools run only when an `authorizeAction` hook
  returns exactly `true`; tools are wrapped as untrusted unless they say
  otherwise; a truncated answer is not an answer; 401 and 403 are a new `auth`
  failure kind that never fails over.

### Line-history correction and recovery procedure (MG-2)

`docs/ops/line-history-corrections.md`. Run on the throwaway database with
synthetic rows:

| Step                                                      | Result                           |
| --------------------------------------------------------- | -------------------------------- |
| DELETE and UPDATE before the procedure                    | Refused (`append-only`)          |
| Authorized transaction (disable, delete one id, enable)   | 1 row removed; trigger reads `O` |
| DELETE and UPDATE after                                   | Refused                          |
| `ROLLBACK` inside a transaction that disabled the trigger | Trigger enabled again            |
| Restore the removed row by INSERT with its id             | Accepted                         |
| TRUNCATE (before the section 9 fix)                       | **Not refused** (MG-6)           |

### Test evidence after remediation

| Check                                                                                    | Result                                          |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Fresh temporary Postgres, latest main, 92 migrations through 0091                        | Applied cleanly                                 |
| Database-backed tests, 27 files, serial                                                  | 96 of 96 pass; 13 of 13 truncate guards enabled |
| Full server suite                                                                        | 4,902 tests: 4,899 pass, 0 fail, 3 skipped      |
| Typecheck, ESLint (zero warnings), Prettier on the changed files                         | Clean                                           |
| Files changed outside the four directories                                               | This document and the correction procedure only |
| Frozen paths touched                                                                     | None                                            |
| Environment, network, clock or randomness reads in the four directories' non-test source | None                                            |
| Temporary database                                                                       | Stopped and deleted after testing               |
| CI on the pushed head                                                                    | Recorded in the pull request                    |

## 9. MG-6 correction · 2026-12-23

Authorized by the founder for MG-6 in migration 0091 only. The other residuals
in section 8 are unchanged.

### What changed

- `0091_history_availability.sql`: a statement-level trigger
  `event_line_history_no_truncate BEFORE TRUNCATE` calling the same refusing
  function, added with `DROP TRIGGER IF EXISTS` then `CREATE`, the pattern of
  migrations 0086 and 0090. Migration 0091 has not run in production, so the
  guard arrives with it.
- `server/src/lib/data-sources/history-at.test.ts`: the regression test (below).
- `docs/ops/line-history-corrections.md`: names both triggers, checks both
  before commit and afterwards, uses probes that cannot change data, and says
  a restored row must carry every column.
- `server/src/lib/test-wipe.ts`: one comment.

### Regression test

"0091 preserves legacy history and enforces replay cutoffs and append-only
writes" now asserts, with error code 23001 (`restrict_violation`) each time:

| Assertion                                                                                            | Result |
| ---------------------------------------------------------------------------------------------------- | ------ |
| UPDATE, DELETE and five TRUNCATE forms (plain, RESTART IDENTITY, CASCADE, ONLY, multi-table) refused | Pass   |
| Row count unchanged; both triggers enabled                                                           | Pass   |
| INSERT accepted; the new row refuses the same eight statements                                       | Pass   |
| Documented correction (row guard lifted, one DELETE by id) works; TRUNCATE still refused during it   | Pass   |
| Recovery by INSERT with the original id                                                              | Pass   |
| A rolled-back correction leaves both guards in force                                                 | Pass   |
| Applying the migration a second time changes nothing                                                 | Pass   |

### Independent verification: VERIFIED

A reviewer who did not write the fix ran, on its own databases:

- 18 TRUNCATE statements (every form, schema-qualified, with a foreign-key
  child), plus UPDATE, DELETE, upsert, MERGE and a CTE delete: all refused,
  rows unchanged, INSERT accepted.
- A production-like run: a database at 0090 with 2,517 legacy rows, then the
  migrator with the new 0091. All rows byte-identical, both triggers enabled,
  `available_at` still NULL on legacy rows.
- An ordinary application role: refused on all three operations, and denied
  disabling or dropping the trigger, replacing the function and
  `session_replication_role`.
- The regression test fails under four mutations (old 0091, a function that
  returns NULL for TRUNCATE, a disabled trigger, the multi-table form alone).
- The correction procedure verbatim on 2,517 rows, and recovery by INSERT.

The reviewer's runbook corrections and its request to assert the error code
were applied afterwards; the mutation checks ran on the test before that
last change.

### What the verification also found (not fixed; outside this authorization)

| Ref  | Finding                                                                                                                                                                                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MG-7 | The table owner can still bypass the guard deliberately (disable or drop the trigger, `session_replication_role`, drop the table, a rewriting `ALTER COLUMN TYPE`). Migrations 0086 and 0090 have the same limit. The guard stops bugs and plain statements, not an owner's deliberate act. |
| MG-8 | `.github/scripts/db-recovery-drill.sh` expected migration version 90 but applied 0091 since the renumbering, so the drill exited with "Missing data or migration". **Fixed under a further authorization; see section 10.**                                                                 |
| MG-9 | CI does not run this regression test: it needs a database and CI has none, so the six checks would stay green with the trigger removed. The evidence for MG-6 is the local database runs recorded here.                                                                                     |
| Note | A database that already applied the old 0091 does not get the guard from the migrator, which skips a recorded migration. Production is unaffected; a local database migrated before this change must be rebuilt.                                                                            |

### Test evidence after the correction

| Check                                                              | Result                                          |
| ------------------------------------------------------------------ | ----------------------------------------------- |
| Fresh temporary Postgres, 92 migrations through the corrected 0091 | Applied cleanly                                 |
| Database-backed tests, 27 files, serial                            | 96 of 96 pass; 14 of 14 truncate guards enabled |
| Full server suite                                                  | 4,902 tests: 4,899 pass, 0 fail, 3 skipped      |
| Typecheck; root lint (zero warnings); Prettier                     | Clean                                           |
| Correction and recovery procedure, by hand on synthetic rows       | Works; both triggers enabled after commit       |
| Frozen paths touched                                               | None                                            |
| Temporary database                                                 | Stopped and deleted after verification          |
| CI on the pushed head                                              | Recorded in the pull request                    |

## 10. Recovery drill correction and merge conditions · 2026-12-23

Authorized by the founder for the drill script only (MG-8). No database
infrastructure was added to CI and no permission was redesigned.

### What changed

`.github/scripts/db-recovery-drill.sh`: the expected migration version on line
104 and the message on line 136 now say 91, not 90. Nothing else.

### Evidence

| Check                                                                    | Result                                                                                     |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Corrected drill, run by the author                                       | Exit 0; `PASS local synthetic recovery: rows=200000 notes=5000 migrations=81,84,91`        |
| Corrected drill, run twice by an independent reviewer                    | Exit 0 both times; row fingerprint `111d6841…5e6246` each time                             |
| The script as it was before the correction                               | Exit 3, `Missing data or migration`                                                        |
| Version 91 removed from the synthetic migration record                   | Drill fails (`Missing data or migration`): the check is not vacuous                        |
| Row trigger absent from 0091, or dropped from the restored database      | Drill fails (`Line update allowed`, or the history comparison)                             |
| TRUNCATE trigger dropped from the restored database only                 | Drill fails at the history comparison                                                      |
| `backup-plan.test.ts`                                                    | 14 of 14 pass                                                                              |
| Other stale references to 90 in the script, its test or the two runbooks | None                                                                                       |
| Clean-up                                                                 | The drill's private cluster and directory are removed on exit; none remained after any run |

Independent verification: **VERIFIED**. The history fingerprint differs
between runs by design (fixture rows carry the current time); it only compares
source with restore inside one run.

### Limitations that remain (documented, not fixed)

1. **CI runs no database regression test (MG-9).** The 27 database-backed test
   files, including the test that proves the append-only guards, need a real
   Postgres and are skipped in CI. The six CI checks pass with those tests
   skipped and would still pass if the guards were removed from the migration.
   Adding a database to CI was not authorized.
2. **The table owner can bypass the guards deliberately (MG-7).** Disabling or
   dropping a trigger, `session_replication_role`, dropping the table and a
   rewriting `ALTER COLUMN TYPE` all work for the owner, as they do for the
   guards of migrations 0086 and 0090. The guards stop application bugs and
   plain statements, including from an ordinary role holding TRUNCATE; they do
   not stop a deliberate statement by the owner. If the application connects
   as the owner, that includes the application's own credentials.
3. **The drill does not execute a TRUNCATE.** It compares triggers between
   source and restore, so it catches a restore that lost the TRUNCATE guard
   but not a migration that never created it. The regression test in section
   9 is the evidence for the guard itself.

### Mandatory before merging: local database test evidence

Because of limitation 1, green CI is not sufficient for this pull request or
for any later change to it. Before PR #576 is merged, the following must have
been run locally on a fresh temporary Postgres migrated from zero, against
the last commit that changes anything other than documentation, and recorded
here:

1. `drizzle-kit migrate` applies every migration through 0091.
2. All database-backed test files pass, run serially (27 files, 96 tests).
3. `bash .github/scripts/db-recovery-drill.sh` exits 0.
4. The temporary database is stopped and deleted.

Any commit after the one recorded below that touches `server/drizzle/`,
`server/src/db/` or a database-backed test voids this evidence and it must be
produced again.

| Commit recorded | Migrations         | Database tests                                  | Recovery drill          | Temporary database             |
| --------------- | ------------------ | ----------------------------------------------- | ----------------------- | ------------------------------ |
| `8c7af481`      | 92 applied cleanly | 96 of 96 pass; 14 of 14 truncate guards enabled | Exit 0, both PASS lines | Stopped and deleted; port free |

## 11. Gate 0 evidence · 2026-12-23

Authorized by the founder: verification and documentation only. No code,
migration, flag or production setting was changed.

### Production

| Check                 | Result                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------- |
| Deployments           | `2cfd1d02` (#580) and `0d1b31bc` (#581): Production, success                                            |
| Health, `/api/health` | HTTP 200; status ok; kill switch false; sports schema present                                           |
| Migrations            | 92 recorded; the newest three match the journal entries for 0089, 0090 and 0091                         |
| Session               | Read-only, forced by the `gate-audit` workflow (run 51475324118)                                        |
| Live forecast store   | Immutability triggers enabled; 0 forecasts recorded after kickoff; market consensus serving             |
| Noted                 | The audit lists stored rows from an unregistered model version (`+f38c46c57189`); not part of this work |
| Not done              | A signed-in workflow; the 0091 triggers were not listed by this audit                                   |

### Local database evidence

| Commit     | Migrations         | Database tests                               | Truncate guards           | Recovery drill          | Temporary database |
| ---------- | ------------------ | -------------------------------------------- | ------------------------- | ----------------------- | ------------------ |
| `0d1b31bc` | 92 applied cleanly | 28 files, serial: 103 of 103 pass, 0 skipped | 14 of 14 before and after | Exit 0, both PASS lines | Deleted; port free |

Run by the implementer, twice. The first run used a worktree in which another
session later began editing files, so it was repeated in a separate clean
checkout of the same commit; the results were identical, and the table records
the repeat. A repeat by an independent reviewer is open. The full server suite
was not re-run locally; CI ran it on #580 and #581.

### Corrections and additions to section 8

- F-1, F-4 and AI-10 are described there as needing a frozen path.
  `lib/inference-gate` is not in `scripts/security/review-freeze.paths`.
- F-2 is fixed by PR #580.
- Three findings from the capability audit join the register: AU-1
  (`noOutcomeHandling` not compared), AU-2 (`expiresAt` not checked by
  `authorizeExecution`), AU-3 (`SIMULATION_DRIFT` names the wrong cause).
- Owner, severity and gate for every residual are in section 12 of
  `docs/strategy/capability-activation-plan.md`, which is the one register.

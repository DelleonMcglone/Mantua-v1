# PR #576 review · 2026-12-23

Review of the four new directories and migration 0091 in PR #576, and the
production check of PR #577, for founder approval. **Nothing in this document
has been fixed.** PR #576 is held: no automerge label, no merge without the
founder's explicit authorization.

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

| Area | Critical | High | Medium | Low | Safe to merge as dormant code | Safe to wire up as it stands |
|---|---|---|---|---|---|---|
| Market intelligence | 0 | 2 | 5 | 6 | Yes | No |
| Portfolio intelligence | 0 | 3 | 4 | 7 | Yes | No |
| External execution simulation | 2 | 5 | 7 | 8 | Yes (simulation only, no path to a venue) | No |
| Agent infrastructure | 0 | 3 | 7 | 5 | Yes | No |
| Migration 0091 | 0 | 0 | 2 | 3 | Yes, with the notes below | n/a |

The recurring pattern across all four directories: the safety
property is real when the caller passes the committed inputs, and is defeated
when the caller passes something else. Each module trusts its caller more than
its header comment says.

## 1. Market intelligence · `server/src/lib/market-intel/`

48 tests pass. No critical finding.

| ID | Severity | Where | What is wrong | Recommended fix | Evidence |
|---|---|---|---|---|---|
| MI-1 | High | `tool.ts:238`; contrast `tool.ts:190-192` | Reference prices pass through with no rights check. Contracts from a venue that was not asked for are dropped, but `references` are appended unfiltered, with price and time. `ReferenceInput.source` is free text, so there is no source to check. A restricted venue's last trade, or a sportsbook consensus, reaches the output. | Give `ReferenceInput` a registry source id; run the same display, commercial and inference check per reference; drop price and time when not usable; deny when the id is missing. | Reproduced, confirmed |
| MI-2 | High | `venue-rights.ts:78`, `tool.ts:169-174`, `tool.ts:258-267` | The model-provider rights check runs only if the caller sets `inferenceDestination`. `comparisonTool()` builds an assistant tool but neither requires nor defaults it, so the obvious wiring sends Polymarket books to the provider, against D-191. The central inference gate would catch it only when `INFERENCE_GATE=enforce`, and that is unset. | Make `inferenceDestination` required for `comparisonTool`. Add the tool to `TOOL_SOURCES` in the same change that allowlists it. | Reproduced, confirmed |
| MI-3 | Medium | `compare.ts:235`, `:248`, `:307-310`, `:370`, `:380` | A fee schedule with a missing, string or negative number gives a row marked `ok` whose net price is NaN or wrong, and it is ranked and can be named best. | In `fees()`, require every number finite and not negative, else `fees_unavailable`. Rank only finite net prices. | Reproduced, confirmed (`!= null` lets NaN through) |
| MI-4 | Medium | `tool.ts:262` against `compare.ts:391-397` | The tool description says a best price is named only when every book is fresh and complete. The code names one whenever two rows are `ok` and none is ambiguous; stale, restricted and partial rows are merely left out with `complete: false`. | Founder's choice: return no best unless complete, or reword the description and rename the field. | Reproduced, confirmed |
| MI-5 | Medium | `tool.ts:190-232`, `terms.ts:57-59`, `equivalence.ts:141-155` | Loaded contracts are never checked against the game and outcome asked for. Contracts for another game are labelled as the asked game. Two contracts with the teams swapped and no mapped outcome are called equivalent. | Mark as ambiguous any contract whose game or leg differs from the input. Require both specs' team keys to be known and equal. | Reproduced |
| MI-6 | Medium | `tool.ts:101-102`, `equivalence.ts:211` | A timestamp far out of range (for example nanoseconds) throws and loses the whole comparison. | Bound-check before `toISOString`; treat as missing. | Reproduced |
| MI-7 | Medium | `equivalence.ts:212-213` | An expiry tolerance of NaN or Infinity makes every expiry match. | Reject a non-finite tolerance. | Reproduced |
| MI-8 | Low | `compare.ts:289-292` | No sanity check on the book: crossed, unsorted, zero-size or negative-price books are scored `ok`. | Validate before walking the book. | Reproduced |
| MI-9 | Low | `tool.ts:46` | Very small sizes give a net price of 0 marked `ok`. | Set a minimum size and step. | Reproduced |
| MI-10 | Low | `venue-rights.ts:59` | Venue lookup reads the prototype chain (`constructor`). The real registries still deny it. | Use `Object.hasOwn` or a `Map`. | Reproduced |
| MI-11 | Low | `tool.ts:202`, `compare.ts:193-194` | The anchor is whatever the loader returns first, so the verdict depends on order. | Choose the anchor deterministically; allow exactly one. | Reproduced |
| MI-12 | Low | `compare.ts:273-284` | Staleness rests entirely on values the loader supplies (`staleMs: Infinity` accepts a 31-year-old book). | Cap `staleMs`; bound the book's age. | Reproduced |
| MI-13 | Low | `tool.ts` (`runComparison`) | Loader errors propagate raw, message included; `now = NaN` throws in one path and not another. | Validate `now`; turn loader failure into a not-comparable result with a generic reason. | Reproduced |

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

| ID | Severity | Where | What is wrong | Recommended fix | Evidence |
|---|---|---|---|---|---|
| PI-1 | High | `optimizer.ts:210-234`, `optimizer.ts:112` | The approved-signal gate is a name match on values the caller supplies: the eligibility list, signal name, version, decision time, segment and probabilities. It skips the integrity, vault-verdict, evidence and kickoff checks that `eligibleProbability` and `parseEligibility` apply. A hand-built list, or a past-dated candidate declaring "early", is allocated. | Export one entry point that reads eligibility, limits and settings itself. Derive the decision time from `asOf` and a kickoff on the event. Take probabilities from `eligibleProbability`. | Reproduced, confirmed |
| PI-2 | High | `optimizer.ts:253`, `change-analysis.ts:168-171`, `scenario-risk.ts:141-143` | Caller `risk` options are spread over the policy's percentile, so a caller can override it. With a 2% weekly budget ($200), `percentile: 5` or `simulations: 1` allocates $798.08 and still reports the budget as within limit. Latent because the committed policy has no weekly budget; it becomes a hard-limit breach the day the owner sets one. | Take the percentile only from the policy. Floor simulations and the fallback correlation. Reject a percentile outside (0, 0.5]. Leave only the seed as an option. | Reproduced, confirmed |
| PI-3 | High | `context.ts:18-26`, `constraints.ts:92-134` | `committedContext` returns raw settings and never applies `risk/responses.ts` `sizingWith`. The drawdown responses and loss-limit stops in policy v3 reach the optimizer only if a caller adds them. `hardLimits` also ignores the per-factor, per-signal, per-settlement-source and concentration limits (all null today). The header's "every limit … checked in one place" is not true. | Apply the active responses in the context. For any non-null policy limit the checker cannot evaluate, refuse instead of skipping. | By reading, confirmed |
| PI-4 | Medium | `optimizer.ts:512-518` | `capacityContracts: Infinity` loops without end, or throws out of the optimizer with the real costs module. Simulation and draw counts are unbounded. | Require finite integer caps; catch cost errors; bound simulations and draws. | Reproduced |
| PI-5 | Medium | `portfolio-view.ts:146-155` | A mark is applied by contract id alone. Another account's 1,000-contract position was valued with a mark built for 10 contracts and reported as reconciled. A duplicate balance doubles equity; a negative quantity is dropped silently. | Key marks by account and contract and require equal quantity; refuse duplicate accounts; warn on non-positive quantities. | Reproduced |
| PI-6 | Medium | `dependency.ts:229-234`, `scenario-risk.ts:90-107` | A NaN correlation gives a "conservative" run with zero probability of loss and a positive bad week, with no flag. | Validate every correlation is finite and in [−1, 1]; treat a NaN pivot as failure. | Reproduced |
| PI-7 | Medium | `dependency.ts:157`, `scenario-risk.ts:179` | The conservative fallback does nothing for draw positions, while the flag text says it assumes positions lose together. | State that no adverse assumption is applied, or carry them at a stressed bound. | Reproduced |
| PI-8 | Low | `optimizer.ts:451-452` | Stake understated against cash cost by up to about 4 cents at large sizes. No limit breach produced. | Round stake up from quantity × price plus costs. | Reproduced |
| PI-9 | Low | `constraints.ts:50,64`, `optimizer.ts:479-492` | Malformed inputs loosen limits: a negative existing cost raises the room; a NaN venue cap is ignored; a null team key skips the per-team limit. | Validate up front and refuse. | Reproduced (first two) |
| PI-10 | Low | `optimizer.ts:390`, `dependency.ts:111` | Duplicate event ids are read first-match in one place and last-match in another. | Refuse duplicate ids. | Reproduced |
| PI-11 | Low | `dependency.ts:38`, `change-analysis.ts:154`, `:269` | Smaller edge cases: an outcome named `constructor`; the draws stress matches lower-case only; duplicate additions accepted. | `Object.hasOwn`; case-insensitive match; refuse duplicates. | Reproduced |
| PI-12 | Low | `optimizer.ts:542-549` | Scale-back rechecks limits but not the Kelly and positive-value tests. | Re-run both at the reduced size. | By reading |
| PI-13 | Low | several | Sorting uses `localeCompare`, so "identical on every machine" is not guaranteed. | Use plain comparison. | Shown |
| PI-14 | Low | `optimizer.ts:452` | `feesUsd` includes delay and other costs, so it can overstate fees. | Report fees separately. | By reading |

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

| ID | Severity | Where | What is wrong | Recommended fix | Evidence |
|---|---|---|---|---|---|
| EX-1 | Critical | `executor.ts:376-383`, `:135-141`; `order-log.ts:167` | A repeat of an existing key skips every pre-send check (stop aside): limits, eligibility and allowlist run only for a new key. An order that failed to place can be resubmitted past an open-order limit of 1 and for a user now marked not eligible. The intent is also stored by reference, so changing its quantity after an outage sent 5,000 contracts against a $500 limit and rewrote the "append-only" log. | Re-run all of `#refusal` before every send. Compare or refuse on `userEligible`. Deep-copy or freeze the intent when recording. | Reproduced, confirmed |
| EX-2 | Critical | `executor.ts:363-371` | Position is counted from recorded fills only. If the fill feed is unread, a filled order counts as zero and a second order breaches the position limit (20 held against a limit of 10). | Count the larger of recorded and venue-reported fills; treat the order's quantity as exposure until fills reconcile. | Reproduced |
| EX-3 | High | `sim-venue.ts:101-109`, `:152`; `executor.ts:157-165` | The "only simulated venues" guard is defeatable three ways (patching a method, subclassing, swapping the prototype). Not a path to a real venue today, but it is the only runtime barrier if an adapter is ever written, and the header's claim is false. | Return a frozen object of closures, or hold a capability in module scope. | Reproduced |
| EX-4 | High | `executor.ts:477-482` | A cancel on an order of unknown fate is dropped without a record; the order then rests indefinitely. | Record `cancel_requested` before any venue call. | Reproduced |
| EX-5 | High | `executor.ts:316-318`, `:569-571`, `:541` | Emergency stop and reconcile ignore an open venue order whose key has a finished local order. The stop reports nothing open while one order rests. No executor-only sequence creates the duplicate in this simulator, so this is defence in depth. | Cancel or flag every open venue order unless the local order under that key is open with the same venue id. | Reproduced with a hand-placed duplicate |
| EX-6 | High | `executor.ts:194-196` | `state()` returns the live state, so `stopped` can be cleared and trading resumed, against "there is no resume in this module". | Return a copy or a read-only view. | Reproduced, confirmed |
| EX-7 | High | `executor.ts:340-341`, `router.ts:310-312` | Eligibility is truthiness, not "exactly true": the string `"false"` is accepted, in both the executor and the router. | `if (x !== true) refuse`. | Reproduced, confirmed |
| EX-8 | Medium | `executor.ts:428`, `:455-474`; `order-log.ts:247-252` | A late submit acknowledgement overwrites newer, even confirmed, state. Conservative direction; the next reconcile corrects it. | Never let an unconfirmed answer replace a finished or confirmed status. | Reproduced |
| EX-9 | Medium | `executor.ts:428`, `:446-452` | An order found under the key is adopted without checking it is the same order (a sell 50 adopted as a buy 10). | Verify parameters on adopt; block on mismatch. | Reproduced |
| EX-10 | Medium | `executor.ts:481` | Cancelling a not-yet-placed order does nothing, and a later resubmit places it. | Record it as abandoned. | Reproduced |
| EX-11 | Medium | `executor.ts:262-264` | Two concurrent submits with one key and different intents: the second silently gets the first's result. | Compare intents before returning the in-flight promise. | Reproduced |
| EX-12 | Medium | `router.ts:314-321`, `:348-353`; `executor.ts:352`, `:414` | NaN for `now`, the maximum quote age or a quote's expiry disables the time checks; an order then never expires. | Require finite times everywhere. | Reproduced |
| EX-13 | Medium | `router.ts:375` | A zero-quantity top level becomes the slippage reference, giving "no liquidity" when there is some. | Filter out zero quantity. | Reproduced |
| EX-14 | Medium | `sim-venue.ts:226-234`; `executor.ts:404-408`, `:553` | The simulator cannot produce "timed out, look-up says absent, order lands afterwards", the classic cause of duplicate orders. The retry rule is unsafe against it on a venue without unique client ids, and the property test's "one order per key" result says nothing about it. | Add a delayed-apply fault. Require unique client ids before any re-send. | By construction |
| EX-15 | Low | `router.ts:235-237` | A negative free position throws, against "invalid requests are a no-trade, not an exception". | Validate inputs. | Reproduced |
| EX-16 | Low | `sim-venue.ts:316-320`, `:444` | The simulated venue can go cash-negative with a maker fee (none in the reviewed schedule). | Reserve maker fees. | Reproduced |
| EX-17 | Low | `executor.ts:300-325`, `:522+` | One thrown error aborts the stop loop and leaves later orders uncancelled and unreported. | Catch per order; report as unconfirmed. | By reading |
| EX-18 | Low | `executor.ts:380-382` | `accepted: true` is returned for an order that will never be sent. | Return a distinct status. | By reading |
| EX-19 | Low | `executor.ts:305`, `:541` | After a restart with a stop in the log, a pending order is skipped by stop and reconcile and stays pending. | Abandon pending orders on stop. | By reading |
| EX-20 | Low | `executor.ts` (constructor) | Settings are unvalidated: zero attempts leaves an order pending for ever; a NaN open-order limit disables it. | Validate on construction. | By reading |
| EX-21 | Low | `executor.ts:491-520` | Concurrent fill pulls can move the cursor backwards. No fill is lost or double-counted. | Serialize pulls per venue. | By reading |
| EX-22 | Low | `sim-venue.ts:122-129`, `:216`, `:386-389` | Shared level objects; a negative partial-fill fault adds depth. Test controls only. | Copy levels; validate faults. | By reading |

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

| ID | Severity | Where | What is wrong | Recommended fix | Evidence |
|---|---|---|---|---|---|
| AI-1 | High (Critical once any adapter makes its own call ids) | `tool-loop.ts:194`, `:209-211`; `provider.ts:145-151`; with `inference-gate/gate.ts:141-156` | The rights gate maps a tool result to a tool by call id, last write wins, and `runTurn` never checks ids are unique. Two calls sharing one id (a restricted tool and an own-records tool) make the gate read both results as own records, so the restricted result reached the provider in enforce mode with nothing withheld. Anthropic issues unique ids, so this needs an adapter that generates its own. An adapter returning the same id every time passes all nine conformance checks. | In `runTurn`, reject any response whose call ids are empty, duplicated or already used this turn. Add a two-call conformance check. Harden `gate.ts` separately (a frozen path; needs approval). Carry provenance on the tool definition, not the name alone. | Reproduced |
| AI-2 | High | `gated-model.ts:152-173` | `syntheticOnlyModel` skips all rights screening and its only guard is `inMemoryFake === true`, which any object can set. It is exported from production source. A plain object with the flag received a restricted tool result verbatim. The only test checks an object without the flag. | Move it to a test-only file, or check membership in a module-private `WeakSet` that only the fakes can add to. | Reproduced, confirmed |
| AI-3 | High | `tool-loop.ts:90-91`, used at `:197` and `workflow.ts:221` | The number check counts the model's own tool inputs as evidence. Production passes tool outputs only. A model that puts "87.5%" in a search query may then state it as fact, and "$9,999 expected profit" passed after a failed call with 9999 in its input. | Use outputs only, and exclude error entries that echo the input. | Reproduced, confirmed |
| AI-4 | Medium | `workflow.ts:142-155`, `:213-222`; part inherited from `assistant/faithful.ts` | The workflow validator has broad false negatives: sign is ignored ("up $0.20" against −0.2), small integers match almost anything, "$250k" and number words are unchecked, step claims are easy to evade and also misfire on negations, wrong names pass. | Do not present it as proof an explanation is true. Compare signed values, require matching units, treat suffixes as unsupported, derive "what ran" from the trace. | Reproduced |
| AI-5 | Medium | `tool-loop.ts:125-166`, `:169-213` | Action tools run from model output with no execution gate; they can run again on the rewrite pass (a second paper order was placed); and when the answer is withheld the user is not told an order was placed. | Offer no action tools on the rewrite pass; require the existing execution gate; always report completed actions. | Reproduced |
| AI-6 | Medium | `tool-loop.ts:31`, `:155`, `:163` | The untrusted-data wrapper is opt-in per tool; production wraps by default. An error thrown by an "own" tool reaches the model unwrapped, instruction text included. | Call the production boundary function, or default to external; always wrap errors. | Partly reproduced |
| AI-7 | Medium | `delegation-sim.ts:144`, `:240`, `:306`; two in existing `trade-simulation.ts:175-193` | Delegation caps and the clock fail open on NaN: a NaN total cap, daily cap or per-trade limit executes; a NaN clock advance means the confirmation never expires. | Validate finite inputs; write comparisons as `!(x <= cap)`. The existing production NaN handling deserves its own fix. | Reproduced |
| AI-8 | Medium | `delegation-sim.ts:228`, `:240`, `:260-263`, `:332` | Cap accounting is check-then-record with no reservation: two concurrent runs each spent $20 against a $20 cap. The harness is sequential, so it does not show a real executor built this way would be safe. | State the limit in the header; add reserve-then-commit if this becomes a design reference. | Reproduced |
| AI-9 | Medium/Low | `delegation-sim.ts:177`, `:245-251`, `:292-299`, `:330` | Misleading outcomes: policy refusals are reported as price drift needing a requote; `send` and posting are simulated as market buys; consent start time is never read; the daily cap never resets; a zero price crashes the run; tiny rounding slips past a limit. | Separate refusal reasons; validate prices; model the day boundary. | Reproduced |
| AI-10 | Medium/Low | `tool-loop.ts:202-205` and the gate's design | Screening gaps that matter once a second destination is approved: tool inputs and the rewrite message (which quotes the previous answer) are not screened, so on failover a second provider could receive text derived from data it is not cleared for. Destination approval is a plain caller array. Not reproducible today: no third-party tool is authorized for any destination. | Do not quote answer text in the rewrite message; pin a turn to one destination; make approval a registry lookup. | By reading |
| AI-11 | Low | `provider.ts:125-138`; `gated-model.ts:128-133` | Failure classifier gaps: string status codes, aborts and timeouts fall to "unknown" (no failover); 401 and 403 are labelled invalid request; the raw error is discarded with no log. | Extend the classifier; log a redacted diagnostic. | Reproduced |
| AI-12 | Low | `conformance.ts:184`, `:196-198` | Conformance checks that cannot fail: the secret check stringifies an `Error` to `{}`; no check for refusal or max-token stops or multi-call ids. | Check `message` and `cause` text; add the missing behaviours. | Reproduced |
| AI-13 | Low | `tool-loop.ts:97`, `:161` | A tool returning a bigint crashes the turn after the tool has run; a truncated answer (`max_tokens`) is accepted as complete; duplicate tool names shadow silently. | Serialize bigint; treat truncation as not answered; refuse duplicates. | Reproduced (first two) |
| AI-14 | Low | `budget-alert.ts` | Float boundaries miss thresholds (2.4 of 3 is not "80%"); a noisy projection one minute into a period; unvalidated thresholds and clock. | Integer cents or an epsilon; validate; minimum elapsed time. | Reproduced |
| AI-15 | Low | `assistant/faithful.ts:25` (existing code) | Quadratic regex time on long dotted text (449 ms at 32k characters); bounded in `runTurn`, not in `validateWorkflow`. | Cap input length. | Reproduced |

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

| ID | Severity | What | Recommended action |
|---|---|---|---|
| MG-1 | Medium | The new unique index is built without `CONCURRENTLY`, inside the migration transaction that runs during the production build. Writes to `event_line_history` wait while it builds. The production row count was not available to this review. | Before merging, read the row count (read-only). A table in the tens of thousands builds in well under a second; a much larger one argues for merging outside game windows. |
| MG-2 | Medium | The trigger makes `event_line_history` append-only for good. No code updates or deletes that table today (search of source, scripts and workflows found none), but any future correction or duplicate-removal job will be refused. No documented procedure exists for an authorised correction. | Accept as intended, and add a short runbook entry: who may disable the trigger, how, and how it is recorded. |
| MG-3 | Low | Rows written before the migration keep `available_at` NULL, and the as-of readers (`history-at.ts:18`, `:47`) exclude NULL. History recorded before the merge is therefore invisible to as-of reads. Conservative and deliberate (no invented availability times), and nothing outside tests calls those readers. | Accept; state it wherever the as-of readers are first used. |
| MG-4 | Low | The new index is weaker than the old (it adds the league), so it cannot fail on data the old index accepted. After the merge, two leagues may hold the same provider event id; the old index can then no longer be recreated. | See recovery below. |
| MG-5 | Low | Deploy window: the migration runs before the new build goes live, so the currently deployed code runs against the new schema for a short time. Its insert is `onConflictDoNothing()` with no named target and omits the new columns, so it keeps working: the default fills `available_at`, `content_hash` stays NULL. | None needed. |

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

| Check | Result |
|---|---|
| Merge | 17:33:23Z, commit `cf138191`; its six PR checks passed |
| Production build log | `drizzle-kit migrate` reported "migrations applied successfully!" at 17:34:22Z; deployment Ready |
| `GET /api/health` on www.mantua.ai | 200, `status: ok`, `env: production` |
| `GET /api/eligibility` | 401 (route exists, sign-in required) |
| `GET /api/ops/eligibility/jurisdictions` | 401 (route exists, operator key required) |
| Unknown route | 404 (so the two above are real routes) |
| Main CI on `cf138191` | CI (typecheck + lint + test), browser e2e, mobile e2e, CSP e2e, auto-merge, combos, vercel-production-guard: all success |
| Direct read of the three tables | See "Open items" |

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

- **Direct read of the three eligibility tables in production: not done.**
  Production database addresses are stored as unreadable sensitive values, and
  the Neon console needs the founder's sign-in. The read-only query:

  ```sql
  SELECT table_name FROM information_schema.tables
  WHERE table_name IN ('age_attestation_events','jurisdiction_policies','eligibility_decisions');
  SELECT count(*) FROM drizzle.__drizzle_migrations;  -- expect 91 before #576 merges
  SELECT count(*) FROM event_line_history;            -- for MG-1
  ```
- Signed-in walkthrough of the age gate in production: the founder's to do.
- No finding in this document has been fixed. Fixing the High and Critical
  items before anything is wired to these modules is a separate piece of work.

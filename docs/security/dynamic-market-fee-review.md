# Security Review — Dynamic Market Hook fee model (D-105)

> **Scope note (2026-10-10, task 076):** this review covers the D-105
> source as deployed on 2026-09-30, which included the regular-season 0%
> gate. The D-105 amendment removed that gate and `REGULAR_SEASON_FEE`
> (`docs/tasks/076-regular-season-fees.md`); the "regular season: 0%"
> rows below describe the reviewed build, and the replacement property
> (`invariant_seasonDoesNotChangeTheRate`) is asserted by the current
> suite. The amended hook needs its own review pass and sign-off before
> deployment.

**Task:** 049 (H-008) in `docs/tasks/049-dynamic-market-fee-model.md`
**Scope:** `contracts/src/hooks/dynamic-market/` — 9 files, the fee-model
change: `RiskPolicy.sol`, `MarketFeeFormula.sol` (new),
`MarketFeeCalculator.sol`, `IMarketStateRegistry.sol`,
`MarketStateRegistry.sol`, `MarketFlow.sol`, `DynamicMarketHook.sol`; plus
the server surfaces that consume the hook (`market-fee.ts`,
`market-fee-telemetry.ts`, `market-fills.ts`, `markets-onchain.ts`).
**Spec:** the owner's fee model (D-105, `docs/decisions/v2-open-decisions.md`)
over `docs/specs/dynamic-market-hook.md` (§28 security model, §44 failure
conditions).
**Methodology:** Trail of Bits skills via
`DelleonMcglone/AI-assisted-security-analysis`, applied in the P5-018 → P5-024
order: audit-context-building, entry-point-analyzer, building-secure-contracts
scanners, sharp-edges, insecure-defaults, static-analysis (Slither),
spec-to-code-compliance, property-based-testing.
**Date:** 2026-09-12
**Reviewer:** AI-assisted (Claude). **Not a substitute for a human audit.**
The external o3 / Gemini review steps in the house process were not run —
this environment has no route to those APIs.

---

## 1. Verdict

**No HIGH and no MEDIUM findings open in the changed code.** Two LOW items
and two informational items are recorded below; none blocks. The
Slither run is unchanged from the P-013 baseline (27 findings, 0 High,
9 Medium, every Medium a previously triaged false positive in files this
task did not alter).

| Severity      | Count | Status                        |
| ------------- | ----- | ----------------------------- |
| HIGH          | 0     | —                             |
| MEDIUM        | 0     | —                             |
| LOW           | 2     | Open, documented (L-03, L-04) |
| Informational | 2     | Recorded (I-03, I-04)         |

---

## 2. Audit context (P5-018)

**What changed and why it is security-relevant.** The hook's fee moved from
a 0.30%–5.00% premium band to a season-gated 0% / 0.10%–0.70% rate shaped by
the pool price. Three new surfaces carry risk:

1. **The season gate** — a boolean that decides whether a pool charges
   anything. Who writes it, when, and whether it can change.
2. **The price-shaped fee** — `feePips = rate × (1 − p)` reads `p` from
   `sqrtPriceX96`, which any trader can move. Whether moving it can lower
   the fee below what the model intends, or push it above the ceiling.
3. **A new external view, `quoteFee`** — the first non-callback function on
   the hook. Whether it leaks a write path or diverges from `beforeSwap`.

**Trust boundaries (unchanged).** PoolManager → hook callbacks (§28.1);
operator → registry registration and pause; keeper → three fee inputs;
everyone → `quoteFee` (view). The server never holds a path into the hook;
it reads `quoteFee` and decodes `MarketFeeUpdated`.

**Value at risk.** No custody: the hook returns a fee to v4 and reverts or
not. Worst case is mispricing — LPs under- or over-compensated within the
band — never loss of principal. The band itself is the control.

## 3. Entry points (P5-019)

| Entry point                            | Caller      | Mutates              | Fee-model relevance                                              |
| -------------------------------------- | ----------- | -------------------- | ---------------------------------------------------------------- |
| `DynamicMarketHook.beforeSwap`         | PoolManager | emits event only     | Returns `rate × (1 − p)` with the override flag; cap check       |
| `DynamicMarketHook.afterSwap`          | PoolManager | `flowOf[id]`         | Folds notional + price into flow/volatility (rate inputs)        |
| `DynamicMarketHook.quoteFee`           | anyone      | nothing (`view`)     | Same `_price` path as `beforeSwap`; reverts where the swap would |
| `DynamicMarketHook.beforeInitialize`   | PoolManager | nothing              | Unchanged gate: registered + dynamic-fee flag                    |
| `DynamicMarketHook.beforeAddLiquidity` | PoolManager | nothing              | Unchanged halt gate                                              |
| `MarketStateRegistry.registerPool`     | operator    | `_states[id]` (once) | **Writes `playoffs`**; once-only, no setter                      |
| `MarketStateRegistry.updateMarket`     | keeper      | 3 keeper fields      | Cannot reach `playoffs`, kickoff, or the rate bounds             |
| `MarketStateRegistry.setPaused/…`      | operator    | pause flags          | Unchanged                                                        |

`quoteFee` is `external view` and calls only `_price` (`private view`);
no storage write is reachable from it. Checked by reading the function
body and by the compiler accepting `view`.

## 4. Vulnerability scanners — building-secure-contracts (P5-020)

Categories walked, with the fee-model-specific answer:

- **Access control.** The only new state, `playoffs`, is written by
  `registerPool` under `onlyOperator` and never again (no setter exists;
  `MarketStateRegistry.t.sol::test_registryExposesNoKickoffSetter` pattern,
  and `FeeManipulation.t.sol::test_keeperCannotTouchTheSeasonFlag`). The
  keeper's `updateMarket` writes three fields and is bounds-checked (§28.4).
- **Arithmetic.** `MarketFeeFormula` uses `FullMath.mulDiv` for the
  512-bit intermediate in `contractFee` and `mulDivRoundingUp` in
  `feeOnInput`; `effectiveFeePips` multiplies a `uint24` by a value ≤ 10 000
  — no overflow possible in `uint256`. Division floors, so rounding can only
  under-charge by < 1 pip; the ceiling is never exceeded by rounding
  (`MarketFeeFormula.t.sol::testFuzz_pipFeeNeverExceedsTheRate`).
  `type(uint256).max` inputs are exercised without revert
  (`test_extremeAmountsDoNotOverflow`, `testFuzz_formulaIsTotal`).
- **Denial of service.** Every fee path is pure/total: zero liquidity, zero
  price, `p > BPS`, stale state all return a value. The season gate returns
  before any driver is read, so a regular-season pool cannot revert on a
  degenerate driver input. No loops.
- **Reentrancy.** `beforeSwap`/`afterSwap` keep the `nonReentrant` latch;
  `quoteFee` is `view`. No external calls other than PoolManager and
  registry reads (both trusted, immutable addresses).
- **Oracle / price manipulation.** Covered in §6 (sharp edges) and by
  `FeeManipulation.t.sol`.
- **Unchecked returns / silent failures.** `registry.marketState` reverts
  for unregistered pools; `poolManager.getSlot0` is a library read.
- **Front-running.** A quote is a view at block N; execution at block N+1
  may see a different `p` or flow. This is the same exposure as any AMM
  quote and is bounded by the fee band; the UI re-quotes on state change.
  Not a finding.
- **Event integrity.** `MarketFeeUpdated` carries the full breakdown, the
  price, the season flag, and the pip fee; the server filters logs to the
  deployed hook address before decoding (`market-fee-telemetry.ts`), so a
  foreign contract in the same transaction cannot forge fee telemetry
  (`market-fee-telemetry.test.ts`).

## 5. Spec-to-code compliance (P5-023) — the fee model

| Spec statement                                                 | Code                                                                                                                       | Evidence                                                                                                                                                                               | ✓   |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Regular season: 0% trading fees                                | `Calc.rate` returns all-zero breakdown when `!playoffs`; `REGULAR_SEASON_FEE = 0`                                          | `MarketFeeCalculator.t.sol::test_regularSeasonIsFreeWhateverTheConditions`; invariant `invariant_regularSeasonIsFree`; hook test `test_regularSeasonPoolIsFeeFreeEvenWhenStaleAndThin` | ✓   |
| Playoffs: fees introduced                                      | `playoffs` per pool at `registerPool`; `Calc.rate` computes when true                                                      | `test_playoffsActivateTheDynamicRate`                                                                                                                                                  | ✓   |
| Dynamic range 0.10%–0.70%                                      | `MIN_RATE = 1000`, `MAX_RATE = 7000`, `clampRate`                                                                          | `RiskPolicy.t.sol`; `testFuzz_feeNeverExceedsTheCeilingAndTheSeasonRuleHolds`; 100k sweep                                                                                              | ✓   |
| Maximum 0.70% — never exceeded                                 | `constant`, no setter; `effectiveFeePips ≤ rate ≤ MAX_RATE`                                                                | `testFuzz_pipFeeNeverExceedsTheRate`, `invariant_feeWithinImmutableBounds`                                                                                                             | ✓   |
| Varies by liquidity, volatility, trading activity, uncertainty | Four premiums, weights 2500 each (activity = imbalance 1500 + directional 1000; uncertainty = deviation 1500 + event 1000) | `test_lowLiquidityRaisesTheRate`, `test_volatilityRaisesTheRate`, `test_activityRaisesTheRate…`, `test_uncertaintyRaisesTheRate`                                                       | ✓   |
| Highest fee at p ≈ 0.50, lower toward 0 / 1                    | `contractFee` ∝ `p × (BPS − p)`; hook returns `rate × (1 − p)`                                                             | `test_perContractFeePeaksAtEvenOdds`, `…DeclinesMonotonically…`, `invariant_perContractFeePeaksAtEvenOdds`                                                                             | ✓   |
| `Fee = C × fee_rate × p × (1 − p)`                             | `MarketFeeFormula.contractFee`; realised on-chain via `effectiveFeePips`                                                   | Shared vectors (Solidity + TS); `testFuzz_pipFeeRealisesThePerContractFormula`; live proof `FullLifecycle.t.sol::_assertLiveFee` (LP fee growth equals the quoted fee)                 | ✓   |
| `p` = contract price from pool state                           | `MarketMath.probabilityBps(sqrtPriceX96, yesIsToken0)` read before the swap in `_price`                                    | `test_feeReadsProbabilityFromPoolStateInBothOrderings`                                                                                                                                 | ✓   |
| Quote equals execution                                         | `quoteFee` and `beforeSwap` share `_price`                                                                                 | `test_quoteFeeMatchesBeforeSwapAndTheEmittedBreakdown`                                                                                                                                 | ✓   |

**One interpretation is recorded, not assumed:** `C` is the
contract-equivalent of the _gross_ input at the pre-trade price. Counting
contracts net of the fee would change the pip formula by `1/(1 + r(1−p))`
(≤ 0.7% of the fee). Documented in D-105 and the task record; the
per-contract fee is therefore exact under the stated definition.

## 6. Sharp edges (P5-021)

- **`p = 0` makes the pip rate equal the full rate.** At a price of zero
  the contracts are worthless, so the per-contract fee is zero while the
  pip rate on the input is `rate`. Harmless (a USDC input at `p = 0` buys
  unbounded contracts and the pool cannot actually sit at 0), but a reader
  expecting "lower fee near 0" to mean a lower _pip_ rate will be surprised.
  Documented in `MarketFeeFormula.sol` and `docs/fee-model.md`. **I-03.**
- **The rate is not constant across `p` when the keeper's model disagrees
  with the pool.** The deviation driver reads `|p − model|`, so pushing
  the price away from the model raises the rate; the per-contract peak at
  0.50 holds for fixed conditions (the spec's statement) and, in the
  scenario matrix, still holds under the moving deviation because
  `p(1−p)` dominates. Recorded so nobody "fixes" it into a constant.
  **I-04.**
- **Exact-output swaps count `C` on the gross input.** See §5. Not a bug;
  a definition.
- **Same-block re-quote is identical; next-block re-quote can differ.**
  Flow decays and the keeper may write; the UI must re-quote on input
  change (it does, 400 ms debounce) and the server quote is fetched in the
  same request as the calldata.

## 7. Insecure defaults (P5-021)

- **Unknown season type → regular season (0%).** Chosen deliberately: a
  provider that omits `season.type` must not switch fees on. The reverse
  default would charge users on data absence. `ingest.test.ts` pins it.
- **Registry never fed → stale → `MAX_RATE`** (playoffs) — unchanged
  fail-closed posture; in the regular season it stays 0%.
- **`playoffs` default in the Solidity struct is `false`** — the same
  fee-free default at the contract layer.

## 8. Static analysis (P5-022)

Slither 0.11.6 with solc 0.8.26, `contracts/script/security/run-slither.sh`
first-party section, outputs at
`docs/security/slither/markets-dynamic-market.{txt,json}`:

| Total | High | Medium | Low | Info |
| ----- | ---- | ------ | --- | ---- |
| 27    | 0    | 9      | 18  | 0    |

Identical counts and detectors to the P-013 baseline. The nine Mediums are
`incorrect-equality` (`MarketFlow`, `Market` ×3), `reentrancy-no-eth`
(`Market` ×2), `uninitialized-local` (`MarketFlow`), `unused-return`
(`DynamicMarketHook`, `MarketFlow`) — all triaged as false positives in
`markets-contracts-review.md` §5 and untouched by this task. **No detector
fires on `MarketFeeFormula.sol`, `MarketFeeCalculator.sol`, or
`RiskPolicy.sol`.**

## 9. Property-based testing (P5-024)

- `MarketFeeCalculator.t.sol` — fuzz over every input incl. the season
  flag: ceiling, band, season rule; per-contract peak for fixed conditions.
- `MarketFeeFormula.t.sol` — fuzz: pip ≤ rate; regular season zero; totality
  over `uint256`; pip-vs-per-contract identity.
- `DynamicMarketInvariant.t.sol` — stateful invariant campaign (four
  invariants) plus the 100 000-call sweep asserting ceiling, band, season
  rule, the `rate × (1 − p)` identity, and that the ceiling is reached.
- `FeeManipulation.t.sol` (H-017) — bounded influence per gameable input.

## 10. Findings

### L-03 — Volatility can be griefed toward the ceiling by price thrashing _(LOW)_

Repeated large price moves saturate the EWMA (20% weight per observation)
and lift the volatility share to its 0.15% maximum; sustained thrashing
therefore raises everyone's rate by up to 0.15% while it lasts. Bounded by
construction, self-defeating (the griefer pays the fee on every leg and
trips the trade cap as risk rises), and reverting within ~20 calm
observations (`test_volatilityGriefingSaturatesAtTheCeilingAndDecays`).
**Recommendation:** none required for launch; a per-block volatility
observation cap is the fix if it is ever observed in the wild.

### L-04 — `feeUsdcRaw` for sells values the YES fee at the pre-trade price _(LOW, telemetry only)_

The telemetry column values a YES-denominated fee at `p` before the swap;
the executed price is a hair different. Analytics-only (never used to
charge), and the pip fee and rate are recorded exactly. **Recommendation:**
accept; note in the analytics docs.

### I-03 — Pip rate at `p → 0` equals the full rate (informational)

See §6. Documented.

### I-04 — Rate depends on `p` through the deviation driver (informational)

See §6. Documented; the spec's per-contract peak holds for fixed conditions
and in the scenario matrix.

## 11. §44 failure conditions — re-walked for the fee model

| Condition                                         | Result                                                                              |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A keeper can increase the fee ceiling             | Pass — `MAX_RATE` is `constant`; keeper writes three bounded fields                 |
| A fee exceeds the ceiling                         | Pass — fuzz, invariant, 100k sweep, live e2e                                        |
| A regular-season swap is charged (new, D-105)     | Pass — calculator, invariant, hook tests                                            |
| A playoff rate falls below the floor (new)        | Pass — `clampRate`, fuzz                                                            |
| A user can directly invoke hook callbacks         | Pass — unchanged `onlyPoolManager`; `quoteFee` is a view with no effects            |
| Zero-liquidity market causes an arithmetic revert | Pass — `_liquidityRatio` guards; scenario matrix row "zero liquidity"               |
| Token ordering changes market math incorrectly    | Pass — `test_feeReadsProbabilityFromPoolStateInBothOrderings`                       |
| Any file exceeds 150 lines                        | Pass — 9 files, max 150 (`MarketFeeCalculator.sol`, `MarketStateRegistry.sol`)      |
| Any TODO or placeholder remains                   | Pass — none                                                                         |
| The 100k-call fee invariant fails                 | Pass — `test_feeInvariantOverOneHundredThousandCalls`                               |
| Backend routing points to the wrong deployment    | N/A until deploy — `DYNAMIC_MARKET_BY_CHAIN` stays empty; the quote degrades to 503 |

## 12. What this review does not do

It does not re-sign the ship gate (`sign-off.md`); that needs the owner's
acceptance of the fee model in production, the still-open M-01, and the
human audit the process requires. It was run before deployment, on the
source at this task's commit; per the security phase rules it must be
re-run on any contract change.

---

## 13. Task 076 re-review — the amended hook at `0x5E9a…28c0` (2026-11-07)

**Why.** The scope note at the top of this document says the amended hook
"needs its own review pass and sign-off before deployment". Task 076
redeployed it on 2026-10-10 without one. This section is that pass, run
on 2026-11-07 against the source commit the deployed bytecode was built
from (`3fcfe93`, verified byte-identical on 2026-10-10 and again from a
GitHub runner on 2026-11-05, `hook-deployments.md`). Task 109.
**Reviewer:** AI-assisted (Claude). **Not a substitute for a human audit**
(`sign-off.md` D2).

### 13.1 The diff, file by file (`contracts/src/hooks/dynamic-market`)

| File                                   | Change                                                                                                                                          | Security-relevant?                                                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `RiskPolicy.sol`                       | `REGULAR_SEASON_FEE = 0` removed; comments on `MIN_RATE`/`MAX_RATE`/`clampRate` reworded                                                        | No new code path. `MIN_RATE`, `MAX_RATE`, `clampRate` unchanged.                                                |
| `MarketFeeCalculator.sol`              | In `rate()`: the early return `if (!i.playoffs) return b;` removed; `b.minRate = MIN_RATE` now set for every pool; `b.playoffs` kept as a label | **Yes — the change.** Every driver path now runs for regular-season pools; see 13.2.                            |
| `MarketFeeFormula.sol`                 | Comment only                                                                                                                                    | No.                                                                                                             |
| `IMarketStateRegistry.sol`             | Comment on `playoffs`: gate → label                                                                                                             | No ABI change; the struct and event keep the field.                                                             |
| `MarketStateRegistry.sol`              | Comments; the "no season setter" reasoning restated                                                                                             | No code change; `playoffs` stays write-once at registration.                                                    |
| `DynamicMarketHook.sol`                | Comments                                                                                                                                        | No. Callbacks, `onlyPoolManager`, reentrancy lock, `quoteFee` unchanged.                                        |
| `script/DeployDynamicMarketHook.s.sol` | New hook-only deploy script against the live PoolManager and registry                                                                           | Deployment tooling; asserts mined address, permission bits and wiring in the deploy transaction. Not hook code. |

No storage-layout change, no ABI change, no new external entry point, no
new keeper-writable field, no new constant. The §3 entry-point table and
the §2 trust boundaries stand as written.

### 13.2 What removing the gate exposes

The early return meant three things never executed for a regular-season
pool. They do now, so each was walked:

1. **Stale keeper → `MAX_RATE`.** A regular-season pool whose registry
   state is stale (§22) used to pay 0 and now pays the 0.70% ceiling. This
   is the fail-closed behaviour the playoffs always had, applied to every
   pool; it does not revert (§44) and the keeper of K-01 writes every pool
   on the live tick, so stale is the outage case, not the normal one.
   Tests: `test_regularSeasonPoolPaysTheDynamicFeeAndClampsWhenStale`
   (hook), `test_regularSeasonStaleKeeperClampsToTheCeiling`,
   `test_staleStateClampsToTheCeilingWithoutReverting` (calculator).
2. **The drivers.** `_liquidityRatio` (zero-liquidity guard),
   `_deviationRatio`, `_eventRatio` and the four `_premium` shares now run
   for every pool. None reads the season; the sum is clamped by
   `clampRate` as before, so the band `[MIN_RATE, MAX_RATE]` holds for
   every pool by construction. Tests:
   `testFuzz_feeNeverExceedsTheCeilingAndTheSeasonChangesNothing`,
   `test_regularSeasonPaysTheSameRateAsThePlayoffs`,
   `invariant_feeWithinImmutableBounds`, `invariant_seasonDoesNotChangeTheRate`
   (the handler re-prices every draw under the other season label and
   counts mismatches; the invariant asserts zero), and the 100 000-call
   sweep `test_feeInvariantOverOneHundredThousandCalls`.
3. **Trade cap.** `tradeCap()` was season-independent before and after;
   unchanged. `test_capShrinksAsRiskRisesAndIsSeasonIndependent`,
   `invariant_capWithinImmutableBounds`.

**Consumers of a zero rate.** Nothing in the hook, `MarketFlow`, the
server mirror (`server/src/lib/sports/market-fee.ts`, `MIN_RATE_PIPS =
1_000` "in every season") or the client copy ("regular season and
playoffs alike") treats `rate == 0` or `playoffs == false` as a sentinel;
grep for a zero-rate branch finds none. The telemetry carries `playoffs`
as a label (L-04's `feeUsdcRaw` valuation is unchanged).

**The season flag's remaining purpose.** The "no season setter" rule was
written so nobody could turn fees on against traders mid-market. Fees are
now on everywhere, so that attack no longer exists; what the write-once
rule still protects is the label's honesty in the breakdown, telemetry
and ticket. `test_keeperCannotTouchTheSeasonFlag` and
`test_registerStoresTheSeasonFlagAndEmitsIt` cover it.

### 13.3 L-03 under every-season fees

L-03 (volatility griefing lifts the rate by ≤ 0.15% while it lasts) was
accepted on three grounds, one of which — "the regular season runs at 0%
where it cannot apply" (`sign-off.md` C4) — no longer holds. The other
two are unchanged by Task 076: the bound is the volatility driver's
quarter share of the 0.60% headroom (`W_VOLATILITY = 2500`), and the
griefer pays the fee they raise on every leg while the trade cap shrinks
against them; the EWMA decays within ~20 calm observations
(`test_volatilityGriefingSaturatesAtTheCeilingAndDecays`). The exposure
now covers every pool rather than playoff pools only; its size per pool
is the same. **Severity stays LOW; the acceptance needs the owner's
re-affirmation**, recorded in `sign-off.md` E3. The mitigation if it is
ever observed (a per-block volatility observation cap) is unchanged.

L-04, I-03 and I-04 are unaffected: none depends on the season.

### 13.4 §44 failure conditions — re-walked for the amended hook

| Condition                                                              | Result                                                                                             |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A keeper can increase the fee ceiling                                  | Pass — `MAX_RATE` is `constant`; keeper writes three bounded fields (unchanged)                    |
| A fee exceeds the ceiling, in either season                            | Pass — `clampRate`; fuzz and invariant over both labels; 100k sweep                                |
| A regular-season swap is priced differently from a playoff swap        | Pass — `invariant_seasonDoesNotChangeTheRate` (replaces the old "regular season is free" property) |
| A regular-season pool with a stale keeper is charged below the ceiling | Pass — fail-closed clamp now applies to every pool (13.2 item 1)                                   |
| A rate falls below the floor                                           | Pass — `clampRate`; `b.minRate` set for every pool                                                 |
| A user can directly invoke hook callbacks                              | Pass — `onlyPoolManager` unchanged; `quoteFee` is a view                                           |
| Zero-liquidity market causes an arithmetic revert                      | Pass — `_liquidityRatio` guard, now exercised by every pool; fuzz over `uint128 liq`               |
| Token ordering changes market math incorrectly                         | Pass — unchanged (`test_feeReadsProbabilityFromPoolStateInBothOrderings`)                          |
| The season flag can be flipped after registration                      | Pass — no setter; `test_keeperCannotTouchTheSeasonFlag`                                            |
| Backend routing points to the wrong deployment                         | Pass — `DYNAMIC_MARKET_BY_CHAIN[5042].hook = 0x5E9a…28c0`, asserted by its test; verified on chain |
| Any file exceeds 150 lines                                             | Pass — the seven hook files are at or under 150                                                    |
| Any TODO or placeholder remains                                        | Pass — none in the diff                                                                            |

### 13.5 Static analysis

**Not re-run.** The environment this pass ran in cannot fetch solc
binaries (the binaries host is denied by its network policy), so the
Slither baseline in `docs/security/slither/` is still the P-013/§8 run on
the gated source. The diff removes one branch and one constant and adds
no construct a detector reads (no new external call, no new state write,
no new arithmetic on untrusted input); the three fee files carried no
detector finding in the baseline. A Slither re-run should accompany the
next hook source change, and `sign-off.md` E5 lists it as outstanding.

### 13.6 Test evidence

The hook's own suites — `test/hooks/dynamic-market/*`: unit, fuzz, the
four-invariant stateful campaign and the 100 000-call sweep — were run
against `main` at the deployed hook source by the contracts workflow's
`workflow_dispatch` step added for this task (#218):

- [run 42403685936](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/42403685936), `workflow_dispatch` on `main` at `d23c471`, job "forge test
  (Arc Mainnet fork)", step "Run Dynamic Market Hook suites", 2026-11-07
  18:58 UTC. Foundry stable, solc 0.8.38 by auto-detect.
- **11 suites, 167 tests passed, 0 failed, 0 skipped** (18.25 s):
  `DynamicMarketHook` 33, `MarketMath` 29, `MarketStateRegistry` 26,
  `RiskPolicy` 24, `MarketFeeCalculator` 18, `MarketFeeFormula` 12,
  `FeeManipulation` 8, `MarketErrors` 7, `SaltMine` 5, `FeeScenarios` 3,
  `DynamicMarketInvariant` 2.
- **Invariant campaign:** 256 runs, 128 000 handler calls, 0 reverts, all
  four invariants pass — `invariant_feeWithinImmutableBounds`,
  `invariant_seasonDoesNotChangeTheRate`,
  `invariant_perContractFeePeaksAtEvenOdds`,
  `invariant_capWithinImmutableBounds` — and
  `test_feeInvariantOverOneHundredThousandCalls` passes.
- The scenario matrix (`test_scenarioMatrix`) prints the "regular season
  (stale and thin)" row at rate 7000 (the ceiling) for every `p`, which is
  13.2 item 1 observed.

The gating Arc Mainnet fork lifecycle test ran green in the same job.

### 13.7 Verdict

**No new finding.** 0 HIGH, 0 MEDIUM; L-03 (LOW) stands with its
acceptance re-affirmed for every-season fees; L-04, I-03, I-04 unchanged.
The amended hook at `0x5E9a…28c0` passes every §44 condition re-walked in
13.4 on the recorded suite run. What this pass does not do: a human audit
(`sign-off.md` D2), a Slither re-run (13.5), and the `quoteFee` probe on a
live market (Task 076; no market exists yet).

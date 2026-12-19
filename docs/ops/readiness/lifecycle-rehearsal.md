# Full market lifecycle rehearsals (Arc Mainnet fork)

Run 2026-12-17 on local forks of Arc Mainnet (`arc-anvil`, which emulates Arc's native USDC). The forks carried no real funds, no real keys, no Circle calls and no on-chain changes on mainnet.

## 1. Contract-level lifecycle: PASS

`forge test --root contracts` on main's contracts: **249 of 249 pass.** This includes:

- `test/integration/MarketLifecycleForkE2E.t.sol`: on an Arc fork, create, split, open the hooked pool, add LP, trade before kickoff, trade in play, freeze on final, resolve, redeem 1:1, market solvent;
- `test/e2e/FullLifecycle.t.sol`: the same journey locally, plus a postponed game returning all collateral.

## 2. Keeper against the deployed registry: PASS

`npm run keeper:fork-proof -w @mantua/server`, 6 of 6 steps:

1. the opening state;
2. no change, so no write;
3. a refresh after 600 s;
4. kickoff gives LIVE at the provider's probability;
5. the final gives FINAL;
6. FINAL is never rewritten.

## 3. Server paths end to end: 15 of 18 at first; 18 of 18 after the #495 fixes

`npm run lifecycle:fork-rehearsal -w @mantua/server`, branch `lifecycle-fork-rehearsal` (commit e30f7b8, not yet merged). The script:

- runs the production code (`createMarketsOnChain`, the D-189 capital engine with an in-memory store, `buildMarketSwap`, settlement with the real dispute window, `reclaimSettledMarkets`) against the fork;
- removes every environment variable from its own process except a short allowlist, so no real secret is visible;
- refuses any RPC but the fork.

**Policy:** reserve 20, 8 markets, daily 80, exposure 80 (the prepared configuration). The seeder is funded with 100 USDC on the fork.

| Step                                             | Result   | Numbers                                                                                                                     |
| ------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1 Fork up, seeder funded                         | pass     | 100 USDC                                                                                                                    |
| 2 Refusal below the reserve                      | pass     | at 30 USDC: `reserve_floor`; 0 transactions, 0 commitments                                                                  |
| 3a Create, open and seed (home and away markets) | pass     | 2 markets, 2 pools, 16 transactions                                                                                         |
| 3b Commitments committed, `funded_at` set        | pass     | 2 committed                                                                                                                 |
| 3c Recorded spend equals the chain               | **FAIL** | chain −24.463984 USDC; recorded 0 + 24.463984; the second market is over its 18 USDC ceiling, which raises a critical alert |
| 4 Second pass for the same game                  | pass     | 0 commitments, 0 transactions, balance unchanged                                                                            |
| 5 Trading                                        | pass     | buy 1 USDC gives 1.292294 YES; sell 0.646147 YES gives 0.560968 USDC                                                        |
| 6 Keeper FINAL, then settlement                  | pass     | freeze opens the 900 s window; a pass inside it waits; after it, home YES wins                                              |
| 7 Redemption                                     | pass     | 0.646147 YES redeems 0.646147 USDC; the losing side reverts `NothingToRedeem`                                               |
| 8a Reclaim                                       | pass     | 4 transactions; seeder gets back 24.115268 USDC                                                                             |
| 8b `returnedRaw` recorded                        | **FAIL** | recorded 0 + 0                                                                                                              |
| 8c Reported P&L equals the chain                 | **FAIL** | report −24.463984; chain −0.348716                                                                                          |
| 9 A send that reverts at simulate                | pass     | marked failed, spend 0, reservation released, 0 transactions                                                                |

**One deviation.** `reclaimSettledMarkets` always uses `seederWriter()`, which needs Circle or a raw key. So on the fork, the registry operator role was handed to an anvil dev account (fork only). Creation, seeding and reclaim ran through the production raw-key writer as that account.

## 4. After the independent review's fixes (2026-12-17): 21 of 21

Re-run on an Arc mainnet fork, with the deployed router v2 (`0xcC4e…05A3`), the production registry, hook, keeper and Resolver signer, and the main commit plus the fixes for F-4, F-5, F-7 and F-8. **PASS, 21 of 21.** Two checks are new:

| Check                                                                 | Result | Evidence                                                                                                                 |
| --------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| 3d "Funded" is measured on the seeder's own position (F-7)            | pass   | seeder position liquidity 4,500,000 on both pools, equal to the target                                                   |
| 6e Keeper key reopens a pool after FINAL; the operator halts it (F-8) | pass   | the keeper's LIVE write lands; the watchdog pauses both pools; the keeper's `setPaused(false)` reverts; a buy is refused |

Every other check passes as before. Redemption (7a and 7b) and reclaim (8a and 8b) now run on paused pools, which shows that a pause does not trap holders or the seed. Check 8c counts the operator's two pause transactions (0.001296 USDC of gas) as an operating cost, not seed capital.

## 5. After the second remediation round (2026-12-17): 21 of 21

Re-run on an Arc mainnet fork at block 36,772,191, on branch `fix-review-remaining` (fixes for F-6 and F-9 to F-16, the F-18 freshness stamp, and watchdog alerting). **PASS, 21 of 21.**

Paths the round changed, and the checks that exercised them:

- **Reclaim (F-12): 8a and 8b.** The seeder withdraws and redeems. The commitment is marked `reclaimed` only after a reclaim with no failure. The losing side's `NothingToRedeem` is the only redeem error swallowed.
- **Raw-key receipts (F-13): every step.** The raw-key writer now throws on a reverted receipt, and no step regressed.
- **Halt watchdog (F-8 follow-up): 6e.** It pauses both pools and raises no alert, because nothing failed.

Not exercised on the fork, but covered by unit tests:

- the Circle-only seeder call policy (F-15), because the fork signs with anvil keys, not Circle;
- the combo allocation (F-10);
- the owner-signed override (F-11), which is a route test with a real secp256k1 signature;
- migrations 0086 and 0088, which were applied to a scratch Postgres 16 and tried against each forbidden change.

## 6. The v3 stack (F-8 on chain, F-17 recovery), 2026-12-16: 24 of 24, and the deployed stack 21 of 21

Branch `f8-f17-stack-v3`, after the adversarial re-check's fixes (D-1, D-2, D-5, D-6).

**v3, `npm run lifecycle:fork-rehearsal:v3 -w @mantua/server`: PASS, 24 of 24** (Arc mainnet fork at block 36,776,574). The script:

- generates fresh deployer, recovery and next-primary keys;
- deploys the stack with `DeployMarketStackV3.s.sol` itself, so the deploy script is tested too;
- runs the whole server lifecycle on the new stack, with a recovery between settlement and reclaim.

| Check                                                                   | Result | Evidence                                                                                                                         |
| ----------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 1 v3 deployed by its script; recovery holds the seat                    | pass   | `registry.operator()` = OperatorRecovery; the acting operator is the seeder                                                      |
| 6e the keeper cannot reopen a FINAL pool (F-8)                          | pass   | the keeper's LIVE write reverts `TerminalState`; the state stays 3; the watchdog still pauses both pools                         |
| R1 the recovery key pauses and locks                                    | pass   | the lost key's `cancel` and `setGlobalPaused(false)` revert `Locked`; its seed withdrawal reverts `NotOperator` (D-1)            |
| R2 72 hours later, after the release, the new primary controls the seed | pass   | `complete()` at the delay minus 2 s → `NotReady`; `router.seeder()` is zero while locked and the new primary after `releaseLock` |
| 8a, 8b, 8c reclaim by the new primary                                   | pass   | both positions withdrawn; the winners it holds redeemed; realized P&L matches the chain                                          |
| R4 the new primary seeds a new game through the server                  | pass   | 2 markets created and seeded                                                                                                     |

In 8a only one of the two markets' winning complements is redeemed. The complements of the split stay in the lost primary's wallet (9 USDC per 10 USDC market here). That is the residual described in `docs/security/operator-recovery.md`.

**The deployed stack, `npm run lifecycle:fork-rehearsal -w @mantua/server`: PASS, 21 of 21**, unchanged by this branch (`operatorRecovery` is null, so every write goes to the registry as before).

## 7. The deployed v3 contracts, configured (2026-12-19): 21 of 21

After the owner deployed the v3 stack and the server was pointed at it, `npm run lifecycle:fork-rehearsal -w @mantua/server` ran on a fork at block 37,104,601 against the real contracts: registry `0x902F…f276`, hook `0xC5C3…68c0`, `OperatorRecovery` `0xeA71…de21` and router v3 `0x6E77…C258`. The recovery contract keeps the operator seat. On the fork only, its `primary` is set to the rehearsal seeder (storage slot 0), because the real primary is a Circle wallet that has no key to sign with locally.

All 21 checks pass:

- the seeder registers pools and pauses through the recovery contract, and seeds and reclaims through router v3;
- check 6e runs in its v3 form: the keeper's write that would reopen a FINAL pool reverts `TerminalState`, and the watchdog still pauses both pools;
- settlement, redemption, reclaim and the capital report tie to the chain.

Two changes to the script came out of this run. It now recognises the deployed recovery contract instead of moving the seat away from it. Check 8c allows one raw unit (0.000001 USDC) between the report and the chain on the deployed stack: the halt's gas is paid in 18-decimal wei while balances are read in the 6-decimal view, so adding the floored gas back can be off by one unit. A larger gap still fails.

The recovery checks R1, R2 and R4 need the recovery key, so they run only in `lifecycle:fork-rehearsal:v3`, on a fresh copy of the same contracts (§6).

## 8. Main `5d8d044b` (2026-12-19, for D-192.7): 21 of 21 and 24 of 24

- **Deployed stack**, `npm run lifecycle:fork-rehearsal -w @mantua/server`: PASS, 21 of 21, fork block 37,111,682. Seeder 100 → 75.535151 USDC for two markets (12.552603 and 11.912246), reclaim returned 24.114781; realized P&L −0.350068 against the chain's −0.350069.
- **v3 mode**, `npm run lifecycle:fork-rehearsal:v3 -w @mantua/server`: PASS, 24 of 24, fork block 37,111,828, first run.

Both must be run again on the exact activation commit.

## Findings

| ID  | Severity     | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Where                                                                                                                         | Proposed fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-1 | **Critical** | **Anyone can withdraw the seed liquidity.** Seeds are added through v4's public `PoolModifyLiquidityTest` router, so the position's owner is the router (salt 0). The router settles with whoever calls it, and the hook has no remove-liquidity check (permissions `0x28C0`: no `beforeRemoveLiquidity`; `beforeAddLiquidity` ignores the caller). On the fork, a stranger's call withdrawing all 4,500,000 liquidity simulated successfully (not sent). | `markets-onchain.ts:396-408`, `:805`; `v4-core/src/test/PoolModifyLiquidityTest.sol:49`, `:91-92`; `DynamicMarketHook.sol:77` | Seed through a liquidity router the seeder owns: a small `SeederLiquidityRouter` that accepts calls only from the registry operator and holds its own positions; or v4's PositionManager, where the position is an NFT owned by the seeder. Either is a new contract deployment and a change to `markets-onchain.ts`: **the owner's decision.** It is not a fix to the hook. **Update:** the owned router is built and tested in #496, and the rehearsal passes 19 of 19 with the new check 5c. Not deployed. |
| R-2 | High         | The balance read can use a block number up to 4 s old (viem's default cache; Arc's chain has no `blockTime`), so spend right after a transaction reads as 0                                                                                                                                                                                                                                                                                               | `server/src/lib/seeder-capital/live.ts:53`                                                                                    | `getBlockNumber({ cacheTime: 0 })`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| R-3 | High         | The capital engine reserves every market of a game first, then measures each market's spend from that one starting balance, so the second market is charged for both. It goes over its ceiling every time, which blocks the rest of the pass and makes P&L, daily and exposure numbers wrong.                                                                                                                                                             | `markets-onchain.ts:578-611`; `engine.ts:570`                                                                                 | Measure each market from the balance just before its own sends                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| R-4 | Low          | The raw-key writer does not check the receipt status, so a reverted transaction is counted as sent (simulate-first mostly covers it)                                                                                                                                                                                                                                                                                                                      | `markets-onchain.ts:263-265`                                                                                                  | Throw a `MarketSendError("receipt")` on `status !== "success"`                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| R-5 | Note         | The hook marks quotes `stale` until the keeper's first write                                                                                                                                                                                                                                                                                                                                                                                              | —                                                                                                                             | none; expected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**Update, 2026-12-17:** R-2 and R-3 are fixed in #495, and the rehearsal passes 18 of 18:

- recorded spend 12.552170 + 11.911814 USDC equals the chain's 24.463984 drop;
- `returnedRaw` totals 24.115268, matching the chain;
- realized P&L is −0.348716 in both the report and on the chain. R-1 blocks any funded market, whatever the limits. The 80 USDC limit bounds the loss, but it does not stop it.

## Testnet

No Arc testnet run was made: the contracts are not deployed on Arc testnet, and the fork exercises the deployed mainnet contracts directly. A testnet deployment would add a second set of contract addresses to maintain without testing anything the fork does not.

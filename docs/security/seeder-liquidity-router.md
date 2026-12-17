# SeederLiquidityRouter: closing R-1

> **v1 retired (review F-1, 2026-12-17).** The v1 router at `0xbAB0dd0A59206Bb66D4Eb0dE11506a61817D710e` has no price guard. Anyone can set a new pool's price before the seed lands, then trade the seed back (`docs/security/independent-review-2026-12-17.md`). The server no longer uses v1, and a test forbids configuring it again.
>
> **v2** adds a `PriceGuard {target, min, max}` to every add. Inside the same unlock as the add, it:
>
> - opens an uninitialized pool at `target`;
> - moves an empty pool (no active liquidity) back to `target` with a 1-unit swap;
> - refuses the add with `PriceOutOfBounds` unless the price is within `[min, max]`.
>
> The server sends `target` = the planned price, within ±1% of its sqrt price. Removals ignore the guard.
>
> **Proof** (`SeederLiquidityRouter.t.sol`):
>
> - the reviewers' attack (an empty-pool price push, or a front-run `initialize`) now earns the attacker nothing;
> - foreign liquidity at a bad price makes the add revert, not lose value.
>
> **v2 deployed 2026-12-17** at `0xcC4eaF450b19De4D68c8f88Aae7768598fED05A3` (tx `0x6f6ebdb270d3cee4a7782a84db593304d595e7916c8491ab5229b88ab6b64107`, block 36764719, by the deployer, gas 0.0326 USDC). Checks:
>
> - `manager()` and `registry()` match the deployed PoolManager and registry;
> - the runtime bytecode equals the build outside the immutables;
> - a stranger's call reverts `NotOperator()`;
> - the operator's add without a guard reverts `BadPriceGuard()`;
> - Sourcify full match.
>
> The server uses v2. Seeding still needs the activation checklist.

v1 status (retired): **deployed on Arc Mainnet 2026-12-17** at `0xbAB0dd0A59206Bb66D4Eb0dE11506a61817D710e` (tx `0x4a53f055ccd241aefeed4051138d58a82679bfe70bc4141dcc26a9be546abd63`, block 36754450, by the deployer, gas 0.0288 USDC). Checks:

- `manager()` and `registry()` match the deployed PoolManager and registry;
- the runtime bytecode equals the build outside the six immutable slots;
- a call from an unrelated address reverts `NotOperator()`;
- Sourcify full match, and the source is shown verified on Arcscan.

Seeding still needs the activation checklist (`SEEDER_LIVE` and the seeder variables are not set).

Original status: **designed, built and tested; NOT deployed.** Deployment is the owner's decision: one transaction from any account, with no role or funds changed. Until it is deployed and its address configured, the server refuses to seed any market (fail closed).

## 1. The finding (R-1, critical)

The fork rehearsal of 2026-12-17 (`docs/ops/readiness/lifecycle-rehearsal.md`) found the following.

- The seeder added pool liquidity through v4's `PoolModifyLiquidityTest` (`0x0cd79B383c3f10F786bF9B942F791283dFB4d6e6` on Arc).
- A v4 position belongs to whoever calls the PoolManager: here, that router. The router lets **any** caller change the positions it holds, and pays the tokens to that caller.
- The dynamic-market hook cannot stop this:
  - its permissions (`0x28C0`) have no `beforeRemoveLiquidity`;
  - `beforeAddLiquidity` ignores the caller.
- So anyone could withdraw every seed.

Exposure today: none, because no market exists on mainnet (`MarketFactory.marketCount()` = 0) and the seeder holds no USDC.

`contracts/test/markets/SeederLiquidityRouter.t.sol::test_R1_testRouterLetsAStrangerTakeTheSeed` reproduces the finding.

## 2. Options considered

|                       | A. Owned router (chosen)                            | B. v4 PositionManager (already deployed: `0x17a69A23…06da`)                                   | C. Change the hook                                                           |
| --------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| New contract          | yes, about 70 lines                                 | no                                                                                            | yes; the hook address encodes its permissions, so a new hook means new pools |
| Who controls the seed | the registry's current operator, read on every call | the NFT owner (the seeder wallet)                                                             | —                                                                            |
| Seeder key rotation   | automatic: the registry handover moves control      | one NFT transfer per position                                                                 | —                                                                            |
| Server change         | an address swap; same call shape                    | larger: Permit2 approvals, action encoding, a token id stored per market, a rewritten reclaim | —                                                                            |
| Audit surface         | new, small code                                     | Uniswap's audited code                                                                        | large                                                                        |
| Gas sponsorship       | add the router to the seeder's Gas Station policy   | add PositionManager and Permit2                                                               | —                                                                            |

**Why A.** It keeps one source of truth for who controls Mantua's capital: the registry operator, already the seeder (D-188). It also makes the smallest change to a payment path that the fork rehearsal has just proven.

B is a sound alternative if the owner prefers no new contract code. It is a larger server change, and every position then needs its own transfer whenever the seeder key changes.

## 3. Design

`contracts/src/markets/SeederLiquidityRouter.sol`

- `modifyLiquidity(PoolKey, ModifyLiquidityParams, bytes hookData)`: the same arguments as `PoolModifyLiquidityTest`.
  - It reverts `NotOperator` unless `msg.sender == registry.operator()`. The operator is read live, so a handover (`proposeOperator` then `acceptOperator`) moves control of every position at once, and the old operator loses it in the same block.
  - It unlocks the PoolManager.
- `unlockCallback`:
  - only the PoolManager may call it, and only inside this router's own unlock;
  - it modifies the position, which is owned by the router and keyed `(router, ticks, salt)`;
  - it checks the liquidity changed by exactly `liquidityDelta`;
  - it then settles each currency from the manager's own ledger (`currencyDelta`, so accrued fees are included): tokens owed are pulled from the operator, tokens due are paid to the operator.
- Native currency is refused. Market pools are always outcome token / USDC ERC-20.
- No owner, admin, pause, upgrade or sweep. It holds no tokens between calls (tested, including fuzzing). A token sent to it by mistake stays there.
- An event, `LiquidityModified(poolId, operator, ticks, liquidityDelta, salt, delta)`, records every seed and reclaim on chain.

### Threats

| Threat                                       | Result                                                                                                                                                                                                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A stranger removes or adds seed liquidity    | reverts `NotOperator` (tested)                                                                                                                                                                                                                      |
| The keeper key, if stolen, touches positions | reverts `NotOperator` (tested)                                                                                                                                                                                                                      |
| Someone calls `unlockCallback` directly      | reverts `NotPoolManager` (tested). The PoolManager only calls back the address that called `unlock`.                                                                                                                                                |
| A compromised operator (seeder) key          | can withdraw the seed to itself. This is the same trust the seeder wallet already holds, since it owns the USDC. Response: emergency shutdown S1 and S2, then a registry handover to a new operator, which moves control of every position at once. |
| A lost operator key                          | positions are stuck until a registry handover. The handover needs the current operator, so this is the same recovery as the registry itself.                                                                                                        |
| A malicious hook                             | the pool key's hook is chosen by the caller, the operator; the server always uses the deployed dynamic-market hook                                                                                                                                  |
| Exit blocked at the final whistle            | no: the hook halts adds and swaps, never removals. `test_feesAndExitAfterFinal` exits after FINAL.                                                                                                                                                  |
| Reentrancy                                   | the only entry is operator-gated, and the callback is manager-only inside our unlock                                                                                                                                                                |

## 4. Server

- `MARKETS_PERIPHERY_BY_CHAIN[5042].seederLiquidityRouter` is `null` until deployed.
- `seedPoolLiquidity` and `reclaimSettledMarkets` use only this router.
- With it null, `createMarketsOnChain` returns `blocked` with "no owned liquidity router (R-1)" **before** any market is created or capital is reserved (`seeder-router.test.ts`). Reclaim returns nothing to do.
- A test fails if the configured seeder router is ever the public test router.

## 5. Evidence

- `forge test --root contracts --match-contract SeederLiquidityRouterTest`: 10 of 10, including a 256-run fuzz test.
- `npm run lifecycle:fork-rehearsal -w @mantua/server`: 19 of 19. The router is deployed on an Arc fork against the real PoolManager, hook and registry. Seeding, trading, settlement and reclaim run through it. Check 5c: the seed is in the owned router, none is in the test router, and a stranger's withdrawal reverts.
- `DeploySeederLiquidityRouter.s.sol` was run against a local fork: it deploys and reports the seeder as the controlling operator.

## 6. Owner steps (in order; none done)

1. Review this design. It belongs in the independent review's scope (`docs/ops/readiness/security-review-package.md`).
2. Deploy, at a terminal with your keystore:

   ```bash
   POOL_MANAGER=0xee196B3F83Fe6f57E074C399DBdeFe07e1407636 \
   REGISTRY=0xEA8c2f329E7eBD9a67FA7E502CEcc938bE3ec7a6 \
   forge script script/DeploySeederLiquidityRouter.s.sol --root contracts \
     --rpc-url $ARC_RPC_URL --account mantua-deployer --broadcast
   ```

   The deployer holds about 0.36 USDC. A contract of this size costs well under that in gas on Arc; confirm the estimate the script prints before broadcasting.

3. Verify the source on Arcscan (web form; see `verify.sh` notes).
4. A PR sets `seederLiquidityRouter` to the deployed address. Its test checks that it is not the test router, and the read-only check `router.registry() == 0xEA8c…` and `router.manager() == 0xee19…`.
5. In the Circle console, if the Gas Station policy covering the seeder wallet lists allowed contracts, add the router.
6. Then the activation checklist (`docs/ops/readiness/activation-checklist.md`) as before.

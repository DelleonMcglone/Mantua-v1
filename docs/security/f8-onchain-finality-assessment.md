# F-8: permanent market finality on chain (assessment)

**Status: assessment only.** No contract was changed or redeployed. A redeploy needs the owner's approval.

## Today

- `MarketStateRegistry.updateMarket` (keeper only) writes any `eventState`, so a stolen keeper key can write LIVE after FINAL and reopen trading.
- The off-chain fix (#501, hardened in this PR) is the halt watchdog: on every live-sync tick, and on its own route, it pauses through the operator every registered, unpaused pool whose game is final, cancelled or postponed, and it pages when it cannot.
- The pause is a second flag that the keeper cannot clear. But the window between a hostile write and the next watchdog run (up to 5 minutes on live-sync) is open, and the defense depends on the server and the operator wallet being up.

## The on-chain fix

Make FINAL (and VOID) absorbing in the registry:

```solidity
// in updateMarket, before writing:
if (s.eventState == EventState.FINAL || s.eventState == EventState.VOID) {
    revert MarketErrors.TerminalState();   // finality is one-way
}
```

Optionally also forbid a return to PRE_GAME from LIVE. The hook needs no logic change: `requireTradeable` already refuses FINAL. It closes F-8 completely for a stolen keeper key, with no time window.

## Feasibility

Feasible, and a small change. But the hook holds the registry address as an **immutable**, the router v2 holds the registry, and every pool's `PoolKey` names the hook. So the fix means a new stack.

| Contract                                                      | Change                     | Why                                                                                                                     |
| ------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `MarketStateRegistry`                                         | new (the fix)              | the rule lives here                                                                                                     |
| `DynamicMarketHook`                                           | redeploy, same code        | immutable registry address; its address must be mined for the v4 permission bits (CREATE2 salt search, off chain, free) |
| `SeederLiquidityRouter`                                       | redeploy, same code        | it reads the registry (v2 checks registered pools and the price guard)                                                  |
| Pools                                                         | new pools for every market | the hook address is part of the PoolKey                                                                                 |
| `MarketFactory`, `Resolver`, outcome tokens, existing markets | **unchanged**              | they do not reference the hook or registry                                                                              |

If the F-17 recovery contract is also adopted, the redeployed router must authorize the recovery contract's `primary()` rather than `registry.operator()` (re-check N2); otherwise the seeder cannot seed or reclaim once the seat moves.

## Cost

- **Gas:** the registry (2.4 KB), hook (7.9 KB) and router (4.8 KB) are about 15 KB of runtime code in all. Router v2 alone cost 0.0326 USDC. Estimate **0.1–0.2 USDC**, plus pool initialization and registration per market (cents).
- **Engineering:** about one day.
  - Change the registry.
  - Add Foundry tests for the terminal rule.
  - Mine the hook salt and update the deploy script.
  - Update the server config (`DYNAMIC_MARKET_BY_CHAIN`, the router address).
  - Update the Gas Station policy allowlist and the seeder call policy.
  - Verify on Arcscan and Sourcify.
  - Run the fork rehearsal on the new stack.
- **No paid service** is needed. The owner signs the deploys.

## Migration

The timing is good now: **no market is funded** (seeding is off), so there is no liquidity to move.

1. Deploy the registry (operator = the Circle seeder wallet, or the F-17 recovery contract if approved; keeper = the keeper key), the hook (mined address, new registry) and the router.
2. Point the server at the new stack. `planMarketPool` derives pool ids from the configured hook, so existing markets get new pool ids automatically. Their old pools are left unregistered and unseeded.
3. Re-run the fork rehearsal and the activation checklist.
4. Retire the old hook and router in the docs, as router v1 was.

If markets were already funded, the seeder would first have to remove its liquidity from the old pools (reclaim) before seeding new ones. That is why doing it before activation is much cheaper than after.

## Recommendation

Do it **before activation**, together with the F-17 recovery contract if approved: one migration, while nothing is funded. Until then the halt watchdog stays the control. The activation checklist names the residual (a window of up to 5 minutes, and the dependency on the operator wallet).

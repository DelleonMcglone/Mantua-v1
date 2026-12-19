# Operator recovery (review F-17)

**Status: built into the v3 market stack, tested, not deployed.** Nothing on chain has changed. Deploying it changes on-chain permissions, so it waits for the owner's approval of [`market-stack-v3-manifest.md`](market-stack-v3-manifest.md).

## Root cause

The `MarketStateRegistry` operator is one Circle developer-controlled wallet, the seeder `0x77Cb…81ba`. If that wallet is lost (Circle account, entity secret) or compromised (a leaked server environment can sign for it, F-18), there is no second way to pause the stack or take the seat back.

The first version of the fix (in #502) could not be deployed. Router v2 lets only `registry.operator()` seed and reclaim, so once the recovery contract held the seat, the seeder could do neither (re-check N2).

## The mechanism

`contracts/src/hooks/dynamic-market/OperatorRecovery.sol` holds the registry's operator seat and splits it between two keys:

| Key          | Holder                                                                                                                         | Can                                                                                                                                                     | Cannot                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **primary**  | the Circle seeder wallet                                                                                                       | register pools; pause and unpause pools; the global pause. Router v3 treats it as the seeder                                                            | move the seat; set the keeper; change the recovery key; act while locked (unpause, register) |
| **recovery** | an **offline** key the owner creates and holds (hardware wallet or encrypted keystore on a machine that never runs the server) | `emergencyPause` (global pause and lock, at once); `releaseLock`; after the delay: replace the primary, hand the seat on, set the keeper, rotate itself | anything else; any change without the delay except pausing                                   |

Anyone may call `complete()` once a change's delay has passed. There is no generic forwarding call.

### Router v3 follows the primary (fixes N2)

`SeederLiquidityRouter` v3 takes the recovery contract's address at deployment. `seeder()` is:

- **while the recovery contract holds the seat and is unlocked:** its `primary`;
- **while it is locked:** nobody (`address(0)`), so no one can add or remove seed (re-check D-1);
- **otherwise:** the registry's operator.

Removals pay `seeder()`. After a recovery, the new primary controls every existing position and receives what it returns.

### Delays

- `delay` is fixed at deployment, at least 48 hours (`MIN_DELAY`). The deploy script sets **72 hours** and refuses anything outside 48 hours to 30 days.
- `emergencyPause` and `releaseLock` take effect at once. Pausing stops trading and seed changes. Settlement and winners' redemptions still work.
- Replacing the primary, handing the seat on, setting the keeper (re-check D-2) and rotating the recovery key (re-check N4) each wait the full delay. A handover is two-step: the new address must accept.

### Who can stop a change

- With no lock, the primary can cancel a pending change. This catches a mistake, or a thief's change started without a lock.
- Once locked, only the recovery key can cancel. A compromised primary cannot block its own replacement.

## Runbooks

**The seeder wallet is compromised, or suspected to be:**

1. With the recovery key, call `emergencyPause()`. Every pool stops, and the old key can no longer unpause, register pools or touch the seed.
2. Create a new primary wallet (an owner action), then call `initiate(ReplacePrimary, <new>)`. A change takes one call: `cast send <OperatorRecovery> "initiate(uint8,address)" 1 <new> --account mantua-recovery --rpc-url https://rpc.mainnet.arc.io`.
3. Wait 72 hours. Watch for the `ChangeCancelled` and `PrimaryCall` events.
4. Anyone calls `complete()`.
5. Point the server at the new wallet (`SEEDER_WALLET_ID`, `SEEDER_ADDRESS`), and check that the new wallet is not on the Gas Station policy's blocked-addresses list (the policy has no allowed-contracts list, so there is nothing to add).
6. Call `releaseLock()`. The new primary unpauses (`setGlobalPaused(false)` on the recovery contract), reclaims finished games' seed and seeds again.

**The seeder wallet is lost, not compromised:** the same steps. The pause is optional, but without it the lost wallet's seed stays in place during the delay.

**The keeper key is compromised:** `initiate(SetKeeper, <new keeper>)`, then `complete()` after 72 hours. Meanwhile, F-8 means the hostile keeper can end games but never reopen them. Pause pools from the primary if live prices are being pushed.

**Moving to a later stack:** first **reclaim all seed** from the router (re-check D-4). After a handover, `seeder()` is the new operator, and if that is a contract it cannot call this router. Then `initiate(HandOverSeat, <new>)`, wait, `complete()`, and the new operator accepts.

**A recovery-key copy is lost:** rotate with the surviving copy: `initiate(RotateRecovery, <new>)`, wait, `complete()`. If every copy is lost, the seat, keeper and primary can never change again. Keep two copies in separate places.

## What was proven

Foundry, `test/integration/RecoveryLifecycle.t.sol` (6 tests on a real PoolManager, hook, router v3, registry, factory, Market and Resolver):

- the primary seeds; a stranger, the recovery key, the deployer and the keeper cannot touch the seed;
- a trader buys; the game ends; the keeper cannot reopen it (F-8); buying is refused;
- the primary is lost: the recovery key pauses and locks; the lost key cannot cancel, unpause or withdraw the seed;
- settlement and the winner's redemption happen during the delay;
- `complete()` reverts at 72 hours minus 1 second and succeeds at 72 hours;
- the seed stays frozen until the lock is released; then the old key cannot withdraw, and the new primary withdraws and redeems;
- the new primary seeds and trades a new game; the old game stays closed;
- a voided game is final and pays at cost;
- the seat can be handed on, and the router follows the new operator;
- the reviewer's two attacks, as regression tests: a stolen primary draining during the lock (D-1), and a stolen primary setting the keeper (D-2). Both now fail.

`test/hooks/dynamic-market/OperatorRecovery.t.sol` (15 tests) covers role separation, the lock, cancel rules, one change at a time, delayed keeper changes, delayed key rotation and its cancellation, no registration while locked, and that no change may target the other key.

Arc mainnet fork (`npm run lifecycle:fork-rehearsal:v3`): the stack is deployed by its own script, and the whole server lifecycle runs on it, with a recovery between settlement and reclaim. **24 of 24** (see `docs/ops/readiness/lifecycle-rehearsal.md` §6).

## Residual risk

- **Split complements stay in a lost wallet.** Seeding splits USDC into YES and NO, then puts one side into the pool. The other side (about 90% of each seed) stays in the primary wallet, not the router. Recovery moves pool positions, not tokens in the lost wallet. On the fork this was 9 USDC per 10 USDC market, half of it on the winning side. A lost key loses it; a stolen key can redeem it. The bound is the seeder's exposure limit (80 USDC under the prepared configuration). Router custody of the complements would remove this; it is a contract and seeding change, an owner decision, and not built.
- **A compromised primary acts at once until the lock.** It can unpause pools, register junk pools or withdraw seed to itself (paid to the primary wallet, which the thief already controls). The lock stops all of it from then on. A watchdog page or the owner's own alert is the trigger.
- **A stolen recovery key** can pause everything (no funds move), and after 72 hours replace the primary and so take the seed (re-check D-3). Any holder of a copy can cancel, and the thief can re-initiate, so a race ends in a stalled, paused stack: funds are not taken while the owner keeps cancelling. Response: warn users, let markets settle, move to a new stack. Two physically separate copies, never online, are the mitigation.
- **Both keys compromised:** no on-chain fix; move users to a new stack.
- **Recovery pauses every market for at least 72 hours**, not just the affected ones.
- **Scope:** the registry operator and keeper only. The Resolver's operator and signer and the factory owner keep their own keys.

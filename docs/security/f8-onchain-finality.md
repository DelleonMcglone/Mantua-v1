# F-8: permanent market finality on chain

**Status: implemented and tested in the v3 market stack, not deployed.** The deployed stack still relies on the halt watchdog. Deploying v3 changes on-chain contracts and permissions, so it waits for the owner's approval of [`market-stack-v3-manifest.md`](market-stack-v3-manifest.md).

## Root cause

`MarketStateRegistry.updateMarket` (keeper only) wrote any `eventState`. A stolen keeper key could write LIVE after FINAL and reopen trading on a finished game. The only defense was off chain: the halt watchdog pauses finished pools through the operator, with a window of up to 5 minutes, and only while the server and the operator wallet are up.

## The fix

`MarketStateRegistry._requireForward`, called by `updateMarket` before it stores anything:

| From                     | Allowed to                                                       |
| ------------------------ | ---------------------------------------------------------------- |
| PRE_GAME, LIVE, CRITICAL | any state (a delayed game may go back to PRE_GAME)               |
| FINAL                    | RESOLVED or VOID only                                            |
| RESOLVED, VOID           | nothing: every write reverts `TerminalState(current, requested)` |

The hook needs no logic change. `MarketFlow.requireTradeable` already refuses FINAL, RESOLVED and VOID for swaps and liquidity adds, and it reads the state separately from both pause flags. So no keeper, operator, primary, recovery key or global unpause can make a finished pool tradeable again. The PoolManager initializes a pool once, and the registry refuses to register a pool twice. Removing liquidity, settlement and redemption are untouched.

The watchdog stays. It now covers what the chain does not: postponed games (below), and a live game whose feed has stopped.

## What it costs operationally (adversarial re-check D-2)

One-way finality makes a wrong terminal write permanent, whether it comes from a stolen keeper key or an honest feed error.

- **Stolen keeper key:** the attacker can end, but never reopen, any registered game. That is a denial of service on those games; settlement still works. Since the re-check, only the recovery key can change the keeper, and only after the 72-hour delay (`Kind.SetKeeper`). A stolen primary can no longer install a hostile keeper.
- **Postponed games:** the keeper used to write VOID. It now leaves them PRE_GAME, and the watchdog pauses the pool. The pause can be lifted if the game is played later. Only a cancelled game is VOID.
- **A false "final" from the feed mid-game:** permanent for that pool. Settlement follows the real result, so no one is paid wrongly, but the game cannot trade again. The data-source rules (two sources, D-186) make this unlikely; it is listed as a residual.

## Tests

- `test/hooks/dynamic-market/MarketStateRegistry.t.sol`: final cannot reopen; final goes only to resolved or void; resolved and void absorb every write; non-terminal states move freely; a fuzz test finds no path back from a terminal state.
- `test/hooks/dynamic-market/DynamicMarketHook.t.sol`: swaps revert once resolved and once voided; RESOLVED→VOID reverts `TerminalState`.
- `test/integration/RecoveryLifecycle.t.sol`: in the full game lifecycle, the keeper's LIVE write after FINAL reverts and the buy is refused; a voided game is final and pays at cost.
- Arc fork rehearsal v3, check 6e: on a fork of Arc mainnet, the keeper's LIVE write reverts with `TerminalState`, the state stays FINAL, and the watchdog still pauses both pools.
- Server: `registry-keeper-plan.test.ts` (postponed is PRE_GAME, the keeper never rewrites a terminal pool).

## Migration

Every pool's `PoolKey` names the hook, and the hook holds the registry as an immutable. So the fix is a new registry, hook and router, with new pools. The factory, Resolver, outcome tokens and existing markets are unchanged. **No market is funded today**, so no liquidity has to move. Steps, addresses, permissions, cost and rollback are in the manifest.

## Residual risk

- Until v3 is deployed, F-8 is mitigated only off chain, by the watchdog (5-minute window; depends on the server and the operator wallet). Its dead-man's switch (`halt_watchdog_stale`) pages when it stops running.
- A wrong terminal write is permanent (above).
- The finished outcome tokens can still be traded outside Mantua, on any hookless v4 pool. That was always true and does not affect settlement.

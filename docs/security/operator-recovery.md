# Operator recovery (review F-17)

**Status: prepared and tested, not deployed.** Nothing on chain has changed. Moving the operator seat to this contract changes on-chain permissions, so it needs the owner's approval.

## The problem

The `MarketStateRegistry` operator is one Circle developer-controlled wallet, the seeder wallet `0x77Cb…81ba`. If that wallet is lost (Circle account, entity secret) or compromised (a leaked server env can sign for it, review F-18), there is no second way to pause the stack or to take the seat back. Pools that are halted stay halted; a compromised operator could unpause finished pools or set a hostile keeper (the F-8 attack).

## The mechanism

`contracts/src/hooks/dynamic-market/OperatorRecovery.sol` takes the registry's operator seat and splits it between two keys:

| Key          | Who holds it                                                                                                                               | What it can do                                                                                                                                             | What it cannot do                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **primary**  | the Circle seeder wallet (today's operator)                                                                                                | register pools; pause and unpause pools; the global pause; set the keeper                                                                                  | move the operator seat; change the recovery key; unpause or set the keeper while locked |
| **recovery** | an **offline** key: a hardware wallet or an encrypted Foundry keystore on a machine that never runs the server, unlocked only by the owner | `emergencyPause` (global pause and lock, at once); release the lock; after the delay, replace the primary or hand the seat to a new address; rotate itself | call any other registry function; act on anything without the delay except pausing      |

Anyone can call `complete()` once a change's delay has passed. There is no generic "execute" function: each allowed registry call has its own function.

### Delays

- `delay` is fixed at deployment and must be at least **48 hours** (`MIN_DELAY`). The proposal is **72 hours**.
- `emergencyPause` and `releaseLock` take effect at once. Pausing only ever stops trading. Removals and redemptions still work, because `requireTradeable` guards only swaps and adds.
- Replacing the primary, or handing the seat on, waits the full delay. A seat handover is still two-step: the new address must call `acceptOperator`.

### Who can stop a change

- With no lock, the primary can cancel a pending change. This catches a mistaken initiation.
- Once the recovery key has locked, the primary cannot cancel. A compromised primary cannot block its own replacement.
- The recovery key can always cancel its own change.

## Recovery runbooks

**The Circle wallet is compromised or suspected to be:**

1. With the recovery key, call `emergencyPause()`. Every pool stops, and the primary can no longer unpause or change the keeper.
2. Create a new primary (a new Circle wallet: owner action). Then `initiate(ReplacePrimary, <new>)`.
3. Wait the delay. Watch the `ChangeCancelled` and `PrimaryCall` events.
4. Anyone calls `complete()`. Then point the server at the new wallet (`SEEDER_WALLET_ID`, `SEEDER_ADDRESS`) and update the Gas Station policy.
5. `releaseLock()`. The new primary unpauses whatever should trade.

**The Circle wallet is lost (not compromised):** the same steps, without needing the pause unless pools must stop.

**Moving to a redeployed stack (for example the F-8 on-chain fix):** `initiate(HandOverSeat, <new operator>)`, wait, `complete()`, and the new operator accepts.

**The recovery key is lost:** nothing changes day to day. Deploy a fresh `OperatorRecovery` with a new recovery key, then move the seat by handover. But a handover needs the old recovery key, so **a lost recovery key with a healthy primary means the seat can never move again**. Keep two copies of the recovery key in separate places.

## Migration requirements (when the owner approves)

1. The owner creates the offline recovery key. Claude never creates or holds it.
2. Deploy `OperatorRecovery(registry, seederWallet, recoveryKey, 72 hours)`, signed with the owner's deployer key. The cost is gas only: the contract is about 3.5 KB, comparable to router v2's deployment (0.0326 USDC).
3. The Circle seeder wallet calls `registry.proposeOperator(<contract>)`. Anyone then calls `acceptOperatorSeat()`.
4. **Server changes, before step 3** (these are not in this PR):
   - The seeder's registry calls (`registerPool`, `setPaused`) go to the contract, not the registry.
   - The halt watchdog's operator check compares `OperatorRecovery.primary()` with the signer.
   - The seeder call policy (F-15) lists the contract with those two functions.
   - The Circle Gas Station policy lists the contract.
5. Re-run the fork rehearsal against a fork with the contract in place.

## Tests

`contracts/test/hooks/dynamic-market/OperatorRecovery.t.sol`: 11 tests against the real `MarketStateRegistry`:

- the seat move;
- the primary's flow;
- the old key losing direct power;
- constructor limits;
- role separation;
- the lock;
- replacing a compromised primary after the delay, which the locked primary cannot cancel;
- the primary cancelling a mistake;
- one change at a time;
- the two-step handover;
- no generic forwarding;
- recovery-key rotation.

## Limitations and residual risk

- **The recovery key is the root of trust.** If it is stolen, the thief can pause everything at once, which is a denial of service but loses no funds. After the delay it can also replace the primary or take the seat. The 72-hour delay and the `ChangeInitiated` event are the window to react in. With the lock on, the primary cannot cancel, so the response is to move users' attention away and let markets settle. Mitigation: keep the key offline, keep two copies, and alert on `ChangeInitiated` and `EmergencyPaused`.
- **Mutual compromise** (both keys) cannot be resolved on chain. The way out is a new stack.
- It covers the **registry operator** only. The Resolver's operator and signer, the factory owner and the keeper have their own keys and are out of scope.
- It does not fix F-8 on chain: a stolen keeper key can still write LIVE after FINAL. The watchdog (off chain) is still the halt, and the lock stops a hostile primary from undoing it.
- Not deployed means not in force: today the operator is still the single Circle wallet.

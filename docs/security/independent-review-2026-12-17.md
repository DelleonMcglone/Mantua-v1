# Independent security review, 2026-12-17

**Scope:** the review package `docs/ops/readiness/security-review-package.md` (PRs #479 and #484 to #491, all 10 attack items) **plus** the `SeederLiquidityRouter` deployed at `0xbAB0dd0A59206Bb66D4Eb0dE11506a61817D710e`.

**What kind of review this is.** It was done by three fresh Claude reviewers. Each got the code and the package's questions, not the authors' conclusions, and worked read-only. Their proofs ran in scratch copies, and nothing was sent on chain.

The key findings were then re-checked by the session that built the code, by reading the code or running a proof test (marked **re-checked**). The rest are the reviewers' own traces (marked **reviewer**).

This is independent of the authors' reasoning, but it is **not a third-party audit**. The same model family wrote the code. The package's requirement for an external reviewer still stands.

## Verdict

**Seeding must stay off.** Three high findings block activation:

- one in the deployed router's design (F-1);
- one that would leave every new market unbuyable (F-2);
- one in settlement (F-3).

**Exposure today is zero:**

- `MarketFactory.marketCount()` is 0;
- `SEEDER_LIVE` is unset;
- the seeder wallet holds 0 USDC;
- all on-chain allowances from the operator are 0 (read on chain by a reviewer).

The router itself held up. No one but the registry operator can add, remove or collect from its positions. Its `unlockCallback` cannot be reached by anyone else. It holds nothing between calls. Removal works under every halt.

## Findings

| ID   | Severity                | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Evidence                                                                                                                                                                                                                                                                                                                                                                                |
| ---- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-1  | **High**                | **Anyone can set a new pool's price before the seed lands, then trade against the seed.**<br>• The hook's `beforeInitialize` ignores the caller and the price (`DynamicMarketHook.sol:70-74`).<br>• The server registers, initializes, splits, approves and seeds in separate transactions, and swallows any `initialize` error as "already initialized" (`markets-onchain.ts` `bootstrapMarketPool`, the `catch {}` around `initialize`).<br>• Neither the server nor the router checks the price before adding liquidity.<br>• In an empty pool a 1-unit swap moves the price to any limit at no cost. | **Re-checked** with a Foundry proof: price pushed from 0.5 to 0.95 for free, then the operator seeded full range (L = 45e6) through the router, and the attacker sold back to 0.5 for a **3.3 USDC** gain. The reviewers measured about 5% of the seed at 0.95, and 30 to 37% at YES 3 to 3.9, which the server's 2×-delta approvals still allow. It repeats per market and per top-up. |
| F-2  | **High** (availability) | **A new market is never marked funded, so buys stay refused.**<br>• `pass.settle` → `markFunded` updates `markets.funded_at` _inside_ `createMarketsOnChain`, but the `markets` row is only written afterwards by `upsertMarketRows`, which does not set `funded_at`. The update matches 0 rows.<br>• Schedule leagues never revisit a market once it has a row. NFL heals only through a top-up that needs free capacity.<br>• Combos have no `markets` row at all.<br>• The fork rehearsal missed this because its fake store keeps `funded` in memory.                                                | **Re-checked** by code trace (`seeder-capital/store.ts:204-214`, `engine.ts:651`, `lib/sports/store.ts` `upsertMarketRows`, `schedule/market-run.ts:118-128`, `routes/cron-sports-sync.ts:156-165`).                                                                                                                                                                                    |
| F-3  | **High**                | **Voids act on one read and skip every settlement safeguard.**<br>• `decideSettlement` (`ingest.ts:204-207`) and `decideScheduleSettlement` (`market-settle.ts:58-60`) return `void` _before_ the delayed/stale check.<br>• A tied final voids too.<br>• Voids skip corroboration, the criteria gate, the dispute window and operator holds.<br>• The contract accepts `voidMarket` on an OPEN or FROZEN market, so one bad provider read (a brief POSTPONED, a 0-0 "final") cancels the winners' payout for good.                                                                                       | **Re-checked** by code. The reviewer's tests: a postponed status on a stale slate voids, and a Sportradar 0-0 final voids while ESPN says in progress.                                                                                                                                                                                                                                  |
| F-4  | Medium                  | **The dispute window belongs to the event, not the winner.** If the winner flips after the window has elapsed, the next pass settles the new winner with no new window, and the review row keeps the old winner (`resolution.ts:559`, `resolution-confidence.ts:97`, `resolution-store.ts:252`).                                                                                                                                                                                                                                                                                                         | reviewer (test)                                                                                                                                                                                                                                                                                                                                                                         |
| F-5  | Medium                  | **The two-source rule quietly drops to one source** in three cases:<br>• the primary provider fails, so ESPN serves alone;<br>• the second source throws;<br>• any `?dates=` call (`cron-resolution.ts:98`).<br>A single-source pass also moves a PENDING_RECONCILIATION review to VERIFIED.                                                                                                                                                                                                                                                                                                             | reviewer (proof)                                                                                                                                                                                                                                                                                                                                                                        |
| F-6  | Medium                  | **Soccer AET/PEN can settle the 90-minute market from the 120-minute score.** The status name is dropped (`espn-schedule.ts:121-122`), and a missing `shortDetail` reads as regular time.                                                                                                                                                                                                                                                                                                                                                                                                                | reviewer (suspected; depends on what ESPN sends)                                                                                                                                                                                                                                                                                                                                        |
| F-7  | Medium                  | **Third-party liquidity counts as funded.**<br>• `poolAtTarget`, `seedPoolLiquidity`, `poolFunded` and the combo check read _total_ pool liquidity.<br>• An attacker adds liquidity through the public test router, the seeder skips seeding and marks the market funded, and the attacker withdraws.<br>• Measure the router's own position instead.                                                                                                                                                                                                                                                    | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-8  | Medium                  | **A stolen keeper key can reopen trading after FINAL.** `updateMarket` accepts any state transition, and `requireTradeable` halts only on FINAL, RESOLVED or VOID. A keeper that goes silent after a game does not halt the pool either.                                                                                                                                                                                                                                                                                                                                                                 | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-9  | Medium                  | **A crashed pass can block the seeder until the owner steps in.**<br>• Tickets are reserved without a `poolId`, and `reconcile` heals only rows that have one.<br>• A 300 s Vercel kill mid-pass leaves rows that block every commitment after 2 h.<br>• The capital lease is never renewed past 15 min.                                                                                                                                                                                                                                                                                                 | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-10 | Medium                  | **Combos can use up the seeder's capacity.** Any signed-in user can create combos that each take an active-market slot and daily budget (`routes/combos.ts:101`).                                                                                                                                                                                                                                                                                                                                                                                                                                        | reviewer (suspected; depends on combo defaults)                                                                                                                                                                                                                                                                                                                                         |
| F-11 | Medium (design)         | **`RESOLUTION_OPS_KEY` alone can resolve any frozen market to any outcome, or void any market, bypassing every gate.** The key is compared in constant time and the route is disabled without the key. But audit rows record no IP, and there is no second person or delay.                                                                                                                                                                                                                                                                                                                              | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-12 | Low                     | Reclaim marks commitments `reclaimed` even when a withdrawal failed (`reclaimSettledMarkets`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-13 | Low                     | The raw-key writer and the keeper never check `receipt.status`, so a reverted transaction counts as success (the earlier R-4). The Circle path does check.                                                                                                                                                                                                                                                                                                                                                                                                                                               | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-14 | Low                     | The sweep lease is released on client disconnect (`job-lease.ts:88`), so a `curl -m 280` workflow can overlap a pass. An operator hold set mid-pass does not stop that pass.                                                                                                                                                                                                                                                                                                                                                                                                                             | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-15 | Low                     | The seeder shares the agent call allowlist, which checks addresses only. That list includes the old test router, PositionManager, Permit2 and `USDC.transfer`/`approve` to anyone.                                                                                                                                                                                                                                                                                                                                                                                                                       | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-16 | Low                     | Append-only tables can be truncated, or have their triggers disabled, by the app role. `resolutions` and `resolution_reviews` have no protection, and the evidence hashes are unkeyed.                                                                                                                                                                                                                                                                                                                                                                                                                   | reviewer (code)                                                                                                                                                                                                                                                                                                                                                                         |
| F-17 | Low                     | **A lost operator key, or Circle blocking the operator's USDC, strands every seed position.** Recovery needs the current operator. The design doc's "stuck until a registry handover" understates this.                                                                                                                                                                                                                                                                                                                                                                                                  | reviewer (trace)                                                                                                                                                                                                                                                                                                                                                                        |
| F-18 | Info                    | **Smaller notes:**<br>• A wrong pending operator cannot be cleared except by re-proposing.<br>• `seedPoolLiquidity` checks for the router after the split. It is unreachable today, but should fail closed on its own.<br>• Schedule freshness checks satisfy themselves.<br>• The `CIRCLE_API_KEY` plus entity secret can sign for every wallet in the entity, and on Arc a wallet can pay its own gas, so no Gas Station setting limits a leaked server env.                                                                                                                                           | reviewer                                                                                                                                                                                                                                                                                                                                                                                |

## Fix status

- **F-1: fixed and deployed.** Router v2 sets the price atomically and checks the bounds. The server sends the guard on every add, and v1 is retired. Proved by 6 new Foundry tests and the fork rehearsal. v2 was deployed by the owner on 2026-12-17 at `0xcC4eaF450b19De4D68c8f88Aae7768598fED05A3` (#500).
- **F-2: fixed.**
  - The creation result carries `funded`, and `upsertMarketRows` writes `funded_at` with the row.
  - Unfunded rows go back to the creation pass.
  - A funded combo skips the pass.
  - The rehearsal checks the flag (3b).
- **F-3: fixed.**
  - A delayed or stale read never voids.
  - With a second source, a void needs it to agree: the same called-off status, or the same tied final.
  - The schedule path needs the stored game to agree.
  - Voids wait out the dispute window, and an operator hold stops them.
  - The NFL and schedule rule sets move to version 2 with the new terms.

- **F-4, F-5, F-7, F-8: fixed** (PR for branch `fix-review-mediums`). F-8 is closed off-chain, by an operator halt; the on-chain one-way rule needs a redeploy of the market stack, which is the owner's call. Details below.
- **F-6, F-9 to F-16 and F-18's freshness stamp: fixed** (branch `fix-review-remaining`), with the owner's decisions on F-10 and F-11. **F-17: prepared and tested, not deployed.** **F-8 on chain: assessed, not redeployed.** Details below. The external third-party review stays mandatory before activation.

## Medium findings F-4, F-5, F-7, F-8: remediation record

### F-4: the dispute window belongs to the event, not the winner

- **Root cause.** The window was stored per game (`resolution_reviews.dispute_window_*`) with no record of the outcome it was waited out for. The executor's gate asked only "is there an elapsed window for this game?". A review that stayed `VERIFIED` while its winner changed was never updated, because the store wrote only on a state change.
- **Affected components.** `server/src/lib/sports/resolution.ts` (`windowGate`, `DisputeWindowGate`), `server/src/lib/sports/resolution-store.ts` (`drizzleDisputeWindow`, `syncConfidenceReviews`), `resolution_reviews`.
- **Remediation.**
  - Migration `0085` adds `dispute_window_outcome` (`winner:<0|1|2>` or `void`).
  - The gate keys each window on the outcome it would settle. A different outcome (a flipped winner, or a resolve turning into a void) starts a fresh full window.
  - An operator hold carries over the restart.
  - A window recorded before this change has no outcome and counts as different, so old rows err toward delay.
  - The review row now records a winner change even when its state does not move, with a history entry.
- **Regression tests.** `resolution-dispute-window.test.ts`, "review F-4": windows are keyed on the winner; a winner that flips after the window elapsed starts a fresh window; a hold carries over the restart; a window without an outcome counts as different.
- **Residual risk.** A winner that flips back and forth restarts the window each time, which delays settlement but never shortens a wait. Corrections that arrive after the on-chain resolve are out of scope: the contract is final.

### F-5: the two-source rule quietly drops to one source

- **Root cause.** `planResolution` derived its policy from whether a second slate arrived this pass (`secondary ? "dual-source" : "single-source"`), not from the league's configuration. When the second feed threw, the primary fell over to ESPN, or the call was a `?dates=` backfill, the pass ran as single-source. The confidence machine then saw a "policy-exempt" final and could move a pending review to `VERIFIED`.
- **Affected components.** `server/src/lib/sports/resolution.ts` (`planResolution`), `server/src/routes/cron-resolution.ts`.
- **Remediation.**
  - The cron passes `secondaryRequired` = the league has two feeds configured (`providerChainFor(league).length > 1`).
  - With it, a pass without the second slate records the policy as `dual-source` and the corroboration as `single-source` ("second source required for this league but unavailable this pass").
  - Every resolve and every void of that league is held on such a pass.
  - Its reviews stay `PENDING_RECONCILIATION`. After the reconciliation timeout they go to `MANUAL_REVIEW`, where a person settles through the audited override.
  - A league configured with ESPN alone stays single-source, as before, and says so in its evidence.
- **This replaces the owner's A6 fallback** ("with one feed down, settlement is single-source"). A feed outage now delays settlement and asks a person, instead of settling on one feed.
- **Regression tests.** `resolution-dispute-window.test.ts`, "review F-5": a resolve is held when the second feed is missing; so is a void; a pending review stays pending (the observation is `single_source_final`); a one-feed league still settles.
- **Residual risk.**
  - A `?dates=` backfill of a two-feed league can no longer settle automatically. Stuck games go to manual review and the override.
  - The schedule leagues settle through their own path (stored game plus fresh read, F-3). They have one feed by configuration, which is a separate, known gap (G1: non-NFL leagues stay at weight 0 until they have a second source).

### F-7: third-party liquidity counts as funded

- **Root cause.** Every "is this pool funded?" read used `StateView.getLiquidity(poolId)`, the pool's total active liquidity, which counts anyone's position.
- **Affected components.** `server/src/lib/sports/markets-onchain.ts` (`poolAtTarget`, `seedPoolLiquidity`), `server/src/lib/seeder-capital/live.ts` (`poolFunded`), `server/src/lib/combos/combo-market.ts`.
- **Remediation.** A new module, `server/src/lib/sports/seeder-position.ts`, reads `getPositionLiquidity` for the seeder router's own full-range position: the key is the router's address, ±887,220 ticks and a zero salt, exactly as router v2 holds it. All four reads use it. With no router configured it reads 0, so nothing counts as funded.
- **Regression tests.**
  - `seeder-position.test.ts`: the key matches v4's `calculatePositionKey` for the router, and differs for any other owner.
  - Fork rehearsal check **3d**: the seeder's own position holds the target on both pools.
  - Check **5c**: the old public test router holds nothing.
- **Residual risk.** None known for the funded decision. Someone else's liquidity can still trade in the pool, which is how an open pool works.

### F-8: a stolen keeper key can reopen trading after FINAL

- **Root cause.** `MarketStateRegistry.updateMarket` (keeper-only) accepts any `eventState`, including LIVE after FINAL. The hook halts only on FINAL, RESOLVED or VOID, or after the 12-hour backstop. The server's keeper never downgrades a terminal state, but a stolen key bypasses the server.
- **Affected components.** On chain: `MarketStateRegistry`, `DynamicMarketHook` (deployed, and the hook holds the registry address as an immutable). Server: `server/src/lib/sports/halt-watchdog.ts` (new), `server/src/routes/cron-live-sync.ts`, `REGISTRY_ABI`.
- **Remediation, without a redeploy.**
  - On every live-sync tick (every 5 minutes), after the keeper, the halt watchdog reads each candidate pool.
  - It **pauses through the registry operator** every registered, unpaused pool whose stored game is `final` or `cancelled`.
  - Only the operator can unpause, so the keeper key cannot undo it.
  - A pause blocks swaps and liquidity adds. Removals and redemptions are not hooked, so the seed is still reclaimed and holders are still paid (proved in the rehearsal: 7a, 8a and 8b run after the pause).
  - Without the operator's Circle wallet configured, it signs nothing and logs an error for each finished pool left unpaused.
- **Regression tests.**
  - `halt-watchdog.test.ts`: the plan, a reopened pool paused by the operator, disabled without a signer, an already-paused pool left alone.
  - Fork rehearsal check **6e**: the real keeper key writes LIVE after FINAL; the watchdog pauses both pools; the keeper key's `setPaused(false)` reverts; a buy is refused.
  - On chain, a paused pool reverting swaps and the keeper not being able to pause are covered by `DynamicMarketHook.t.sol::test_swapRevertsWhenPaused` and `MarketStateRegistry.t.sol::test_keeperCannotPause`.
- **Residual risk.**
  - **A short window.** The pause lands on the same tick as the keeper's FINAL write, so a reopen can trade only in the seconds between the two, or for at most one tick if a pause fails and is retried. Until the feed reports the final, the pool is LIVE anyway, as in normal play. Bounded by the trade cap and the dynamic fee.
  - The watchdog depends on the operator's Circle wallet. That is the same wallet that seeds, so it is configured exactly when markets exist.
  - Each finished pool costs one operator transaction.
  - The full fix, making FINAL one-way in `updateMarket`, needs a redeploy of the registry, hook and pools: the owner's decision.

### Independent verification of these fixes

A fresh reviewer, given the findings and the diff but not the author's conclusions, re-checked the four fixes read-only. Its first pass returned F-5 and F-7 **closed**, F-4 and F-8 **partially closed**, and the void-window change **sound**. It found:

| Defect                                                                                                                                              | Severity   | Fix                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------- |
| Schedule-league resolves carried no winner, so every window keyed as `winner:unknown` and a corrected final skipped its window (proved with a test) | Medium     | `planScheduleResolution` sets `gameWinner`; test in `market-resolution.test.ts`                                     |
| A winner change after one market of a pair resolved would settle the other on the new winner                                                        | Medium-low | A winner change on a `RESOLVED` review escalates it to `MANUAL_REVIEW`                                              |
| The watchdog never saw markets the database already marks resolved                                                                                  | Medium-low | `listHaltCandidates`: the keeper's pools plus resolved markets whose game started in the last 14 days               |
| Postponed games were not paused                                                                                                                     | Low        | `postponed` added (the keeper already writes it as VOID)                                                            |
| A signer that is not the registry operator would fail every tick, quietly                                                                           | Low        | The watchdog checks `registry.operator()` first and refuses, with an error log                                      |
| A single-source pass could overwrite the review's recorded winner                                                                                   | Low        | Only a pass that could settle records a winner change, and never on `MANUAL_REVIEW` or `DISPUTED`                   |
| The row inserted for a void window starts `VERIFIED` / `dual-source`, even for one-feed leagues                                                     | Low        | Not changed: it only records the window. Settlement still goes through `planResolution`, which holds. **Residual.** |

It also noted test gaps, which remain:

- The store's `ne(outcome)` reopen clause, the winner-change branch and the void-row insert have no database tests (the suite runs on a stub database).
- F-7's callers are covered only by rehearsal check 3d.
- The live-sync and cron wiring have no route tests.

**Second pass (same reviewer, on the fixes above): F-4, F-5, F-7 and F-8 all Closed.** It re-ran its schedule-league proof, which now fails as it should: the window restarts and nothing resolves.

Low residuals it left open, all recorded here for the owner:

- **14-day watch on resolved markets.** A resolved pool older than that is not watched. This is safe as long as every seed is reclaimed within 14 days. The activation checklist now checks that reclaim happens.
- **A false "postponed" read pauses a pool for good.** The status comes from one feed. This costs liveness, not safety; the operator can unpause.
- **The void-window row starts `VERIFIED`.** A postponed game that is later played and never gets its second-source check stalls instead of being escalated. Safe, because settlement still holds.
- **RPC load.** The watchdog reads each candidate pool every tick. A failed read now skips only that pool (fixed after this pass, with a test).
- **No database tests** for `listHaltCandidates`, the `RESOLVED` → `MANUAL_REVIEW` escalation, or the void-row insert. No route test for the `secondaryRequired` wiring.
- **Watchdog failures are logged at error level but not routed to an alert.**

**This is not a third-party audit.** The same model family wrote and reviewed the code; the package's requirement for an external reviewer still stands.

### Found while fixing: voids could wait forever

A void waits out the dispute window (F-3). But a called-off game has no `resolution_reviews` row (rows start at a final), so the window was never saved and every pass reopened it. `drizzleDisputeWindow.open` now inserts the row that carries the window, with the outcome `void`, when none exists.

## Remaining findings: remediation record (second round, 2026-12-17)

Branch `fix-review-remaining`, after #501. Each entry gives the root cause, what changed, the regression tests and the residual risk.

### F-6: soccer finals after extra time or penalties

- **Root cause.** The ending was read from the status detail only. A soccer final whose feed said "FT" after extra time, or that named the ending only in the status name, settled as a regular-time result.
- **Change.** `finalEnding` (`schedule/espn-schedule.ts`) reads the detail first, then the status name (`STATUS_FINAL_AET` gives AET, `STATUS_FINAL_PEN` gives PEN, overtime gives `Final/OT`), then a shootout. A soccer final that is not plainly regular time is `unconfirmed`, and settlement holds it.
- **Tests.** `espn-schedule.test.ts` "review F-6", including `Final/2OT` kept as is.
- **Residual.** It depends on the feed's labels. A wrong label that looks like regular time is still trusted; the store-agreement rule and the dispute window are the backstop.

### F-9: a crashed pass blocks the seeder

- **Root cause.** The capital lease was never renewed, and a reservation made before the pool id was known could not be reconciled.
- **Change.**
  - `LeaseStore.renew`: each reservation renews the lease, and a pass that lost it is refused (`lease_lost`).
  - `reconcile` reads a missing pool id from the chain (`seedPoolIdOf`). A market never created means nothing was seeded, so the row is marked `failed` and the capital released.
- **Tests.** `engine.test.ts` "review F-9 and F-12".
- **Residual.** A row whose chain read fails stays unverified (fails closed) until the next pass or the owner's `resolve`.

### F-10: combos can use up the seeder (owner decision)

- **Root cause.** Combos reserved capital as ordinary seeds, under the same limits.
- **Change.**
  - Every commitment carries a `scope` (migration 0087), `standard` or `combo`. Each scope has its own limits (`SEEDER_STANDARD_*`, `SEEDER_COMBO_*`), checked after and in addition to the global ones.
  - Standard defaults to the global limits. **Combo defaults to zero.**
  - While the combo allocation has no room for one seed, no combo market is created on chain: callers get the existing "no capacity" answer.
  - Simulated combo pricing and previews do not use the seeder and are unchanged.
- **Tests.** `engine.test.ts` "review F-10" (zero by default, separate counting, the global limit still binding, env defaults); `combo-market.test.ts`.
- **Residual.** None for capital. Users asking for a real combo get "no capacity" during the pilot.

### F-11: the ops key alone could settle any market (owner decision)

- **Root cause.** One secret, held by the server and the owner, authorized any override.
- **Change.**
  - An override takes three steps: the ops key proposes; the owner signs the exact proposal offline; the ops key executes.
  - The proposal is bound to the chain, market, action, outcome, evidence hash, a random nonce and a validity window. The window opens after a review delay (30 minutes by default, 10 at least) and lasts 24 hours.
  - The owner's key is a Foundry keystore unlocked by a typed password. The server holds only its address, `OVERRIDE_OWNER_ADDRESS`, and refuses one equal to any server signing key.
  - Execution checks the request against the row, the row against its own message, and the signature. It then uses the authorization atomically **before** sending.
  - Every step and refusal is audited. The table (migration 0088) refuses deletes and any change to a used, cancelled or bound field.
  - Without the owner address, overrides are closed.
  - Runbook: `docs/ops/readiness/settlement-override.md`.
- **Tests.** `resolution-ops.test.ts` "review F-11", covering:
  - closed without an owner, or with a server key as owner;
  - the review delay, then one use, then a replay refused;
  - a stranger's signature;
  - another outcome, market or action;
  - expiry;
  - cancel;
  - an edited stored row;
  - the cron secret refused.

  A `cast wallet sign` signature was checked to verify under viem. Migration 0088 was applied to Postgres 16, and each forbidden change refused.

- **Residual.** The owner's machine while the keystore is unlocked; one person, not two. Raw-key recovery outside the route stays possible for the resolver signer's holder (D-104).

### F-12: reclaim marked done on failure

- **Change.**
  - `reclaimSettledMarkets` calls `reclaimed` only when the market's reclaim had no failure. Otherwise `reclaimIncomplete` keeps it committed, adds what came back to `returnedRaw`, and raises `seeder_reclaim_incomplete`.
  - Redeem swallows only `NothingToRedeem`.
- **Tests.** `engine.test.ts`; rehearsal 8a and 8b.

### F-13: reverted receipts counted as success

- **Change.** The raw-key writer, the keeper and agent commerce throw on `receipt.status !== "success"`.
- **Tests.** `registry-keeper.test.ts` "review F-13"; every rehearsal step uses the raw writer.

### F-14: lease released on disconnect; hold set mid-pass ignored

- **Change.**
  - The job lease is released on `finish` only; a disconnected client leaves it held until the TTL.
  - `DisputeWindowGate.heldNow` re-reads the hold right before each submit. A failed read counts as held.
- **Tests.** `job-lease.test.ts`, `resolution-dispute-window.test.ts` "review F-14".

### F-15: the seeder shared the agent's address-only allowlist

- **Change.** `seeder-call-policy.ts` allows the Circle seeder exactly these calls:
  - `createMarketIfAbsent` on the factory;
  - `registerPool` and `setPaused` on the registry;
  - `initialize` on the PoolManager;
  - `modifyLiquidity` on the seeder router;
  - `swap` on the swap router;
  - `split`, `merge`, `redeem` and `redeemInvalid` on factory-made markets;
  - `approve` only to those spenders.

  A USDC `transfer`, an approval to a stranger, role changes and the retired routers are refused.

- **Tests.** `seeder-call-policy.test.ts`.
- **Residual.** Circle's entity secret can still sign outside this code (F-18).

### F-16: append-only records could be rewritten

- **Change.** Migration 0086 makes:
  - `resolutions` refuse UPDATE, DELETE and TRUNCATE;
  - `resolution_reviews` refuse DELETE and TRUNCATE;
  - the ledgers (`ledger_events`, `pnl_records`, `trade_calls`, `theses`, `portfolio_audit_log`, `market_rule_snapshots`, `event_revisions`) refuse TRUNCATE, which their row triggers did not see.
- **Tests.** Applied to Postgres 16; each forbidden statement refused, and the migration re-runs cleanly. No server code updates or deletes these rows.
- **Residual.** The database owner role can drop a trigger. A separate migration role is an owner action on Neon.

### F-17: no operator recovery (owner decision: prepare and test only)

`OperatorRecovery.sol` is prepared and tested (11 Foundry tests, Slither triaged), not deployed. Its design, the runbooks, the migration steps and the residual risks are in `docs/security/operator-recovery.md`. The main residual: the offline recovery key is the root of trust.

### F-18: the smaller notes

- **A wrong pending operator.** Confirmed, low. Re-proposing overwrites it, and the seat moves only when the pending address accepts. Runbook: the operator re-proposes itself. No code change.
- **`seedPoolLiquidity`'s router check.** Already fails closed before the split (fixed in #499).
- **Schedule freshness satisfied itself.** Confirmed and fixed. The settlement pass stamped its slate with the time of planning, so a cached read always looked fresh. It now carries each read's own fetch time, and the oldest one counts (`market-run.ts`).
- **Circle entity scope.** Confirmed, not fixable in code. The fix is a separate Circle entity for the seeder, an owner action. It is recorded as an owner acceptance item on the activation checklist.

### Watchdog isolation and alerting

- **Alerts.** The halt watchdog now raises two critical alerts:
  - `halt_watchdog_blocked`: finished pools are unpaused and there is no operator signer;
  - `halt_watchdog_failed`: a read or a pause failed.

  A watchdog throwing inside live-sync raises the second.

- **Isolation.** It has its own route, `/api/cron/halt-watchdog`. Any alert makes the route answer 500, so the scheduler's failure notice is a second channel. A daily Vercel cron is the backstop. The 5-minute cadence is a cron-job.org job, which is the owner's to add.
- **Tests.** `halt-watchdog.test.ts`, 8 tests.

### F-8 on chain

Assessed in `docs/security/f8-onchain-finality.md`:

- FINAL and VOID become absorbing in the registry;
- the registry, hook and router are redeployed, with new pools;
- markets, the Resolver and the factory are unchanged;
- about 0.1 to 0.2 USDC of gas and a day of work;
- cheapest before activation, while nothing is funded.

Not redeployed. Implemented in the third round (below) as the v3 stack, still not deployed.

### Independent re-check of the second round

A fresh read-only reviewer, given the diff and the questions but not the author's conclusions, returned F-6, F-9, F-10, F-11, F-13, F-14, F-15, F-16, the F-18 freshness stamp and the watchdog **closed**, and found:

| #   | Severity     | Defect                                                                                                                                                                                                                                                                    | Fix                                                                                                                                                  |
| --- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | Medium       | The F-12 change told a losing side's redeem revert apart by its name, but `MARKET_ABI` did not declare `NothingToRedeem`, so viem never named it: every settled market where the seeder holds losing tokens would stay `committed` and count against exposure for 14 days | fixed: the ABI declares the errors, and `isNothingToRedeem` walks the decoded error chain; `reclaim-redeem.test.ts` uses viem's real revert decoding |
| N2  | High, latent | Moving the operator seat to `OperatorRecovery` would lock the seeder out of router v2 (it accepts only `registry.operator()`), stranding the seed                                                                                                                         | documented as a blocking migration requirement in `operator-recovery.md` and the F-8 assessment; nothing is deployed                                 |
| N3  | Low          | `MANTUA_ADMIN_PRIVATE_KEY`'s address was not in the owner-address check                                                                                                                                                                                                   | fixed                                                                                                                                                |
| N4  | Low (doc)    | The recovery doc understated a stolen recovery key (it can rotate itself at once) and omitted that a compromised primary acts until the lock                                                                                                                              | documented                                                                                                                                           |
| N5  | Low          | The owner signed without seeing the evidence text                                                                                                                                                                                                                         | fixed: the proposal returns the evidence, note and game, and `override:sign` shows them and refuses if the evidence does not match the signed hash   |
| N6  | Info         | A used authorization is spent even if the transaction fails                                                                                                                                                                                                               | by design (safe); documented in the runbook                                                                                                          |

Residuals it named: F-15 checks functions but not their arguments; hold and release still need only the ops key (they can delay settlement, not settle); a crashed function keeps the resolution lease up to its 10-minute TTL.

### Checks run after this round

- Server suite: 4,046 pass, 0 fail (after the re-check fixes).
- Typecheck and eslint on the changed files: clean.
- Frozen-model check: pass.
- Foundry: 276 pass.
- Slither: 0 untriaged results; 8 new informational results on `OperatorRecovery`, triaged.
- Fork rehearsal: 21 of 21 (`lifecycle-rehearsal.md` §5).

## Third round: F-8 and F-17 in a v3 stack (2026-12-16, branch `f8-f17-stack-v3`)

The owner authorized the on-chain fixes as a **prepared** redeploy: contracts, tests and a manifest, with no mainnet transaction until the owner approves [`market-stack-v3-manifest.md`](market-stack-v3-manifest.md).

### F-8: one-way finality on chain

- **Root cause:** `updateMarket` let the keeper write any state.
- **Components:** `MarketStateRegistry`, and through it the hook and router (new stack).
- **Fix:** FINAL may move only to RESOLVED or VOID, and RESOLVED and VOID absorb every write (`TerminalState`). The watchdog is kept.
- **Tests:** 5 registry tests, including a fuzz test; the hook tests; the full-lifecycle integration test; fork rehearsal 6e on v3.
- **Residual:** a wrong terminal write is permanent; postponed games are kept reversible. See [`f8-onchain-finality.md`](f8-onchain-finality.md).

### F-17: recovery that works with the router

- **Root cause:** a single operator wallet. The first recovery contract was incompatible with router v2 (N2).
- **Components:** `OperatorRecovery`, `SeederLiquidityRouter` v3, the deploy script, and the server's operator routing (`operator-routing.ts`, the halt watchdog, the seeder call policy, `markets-onchain.ts`, `markets-key-check.ts`).
- **Fix:**
  - The router follows the recovery contract's primary, and nobody while locked.
  - Key rotation waits the delay (N4).
  - The keeper is set only by the recovery key after the delay.
- **Tests:**
  - `RecoveryLifecycle.t.sol` (6): seeding, settlement, reclaim and payouts through a lost primary and the 72-hour delay;
  - `OperatorRecovery.t.sol` (15);
  - server routing tests;
  - fork rehearsal R1, R2 and R4.
- **Residual:** the split complements in a lost wallet; a stolen recovery key. See [`operator-recovery.md`](operator-recovery.md).

### Adversarial re-check of the v3 branch

A fresh read-only reviewer, given the branch and questions but not the author's conclusions, wrote its attacks as Foundry tests. It found F-8's one-way rule holds (no path reopens a finished pool), the deploy script safe, and the server routing correct with v3 unconfigured. Defects:

| #   | Severity   | Defect                                                                                                                                                                                            | Fix                                                                                                                                                                                            |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-1 | High       | During the recovery lock, a stolen primary could still withdraw every seed position through the router (the router never read `locked`). Proven by an attack test                                 | fixed: `router.seeder()` is nobody while locked; the attack is now a regression test that fails; fork check R1                                                                                 |
| D-2 | Medium     | One-way finality makes a hostile keeper's terminal writes permanent, and a stolen primary could install one at once. Feed errors are permanent too, and the keeper wrote VOID for postponed games | fixed: `setKeeper` only through the recovery key after 72 hours (`Kind.SetKeeper`); a postponed game stays PRE_GAME and is paused (reversible). A false "final" from the feed stays a residual |
| D-3 | Medium     | A stolen recovery key can now take the seed after 72 hours (not only pause); the doc said "loses no funds"                                                                                        | documented: cancel race, two offline copies, alerts on `ChangeInitiated`                                                                                                                       |
| D-4 | Low/Medium | Handing the seat to another contract strands router positions                                                                                                                                     | documented: reclaim all seed before any handover                                                                                                                                               |
| D-5 | Low        | After a handover the watchdog would send `setPaused` to the wrong contract                                                                                                                        | fixed: the operator and the write target are read from the chain together (`resolveOperator`)                                                                                                  |
| D-6 | Low        | The deploy script did not check the chain or the PoolManager, or bound the delay                                                                                                                  | fixed: Arc 5042, the DM PoolManager, 48 hours to 30 days; the manifest passes `--sender`                                                                                                       |
| D-7 | Info       | A primary could register a pool while locked                                                                                                                                                      | fixed: refused while locked. Trading finished tokens on hookless pools elsewhere remains possible and harmless                                                                                 |

### Watchdog: missed runs

- **Root cause:** a watchdog that stopped being called raised nothing.
- **Fix:**
  - Migration 0089 `ops_heartbeats`.
  - Every real run, from the route or from live-sync, records a heartbeat.
  - `halt_watchdog_stale` fires after 15 minutes without a successful run: critical once `SEEDER_LIVE=1`, and then the alert probe pages.
- **Tests:** 5 alert tests; the route tests pin the heartbeat; the migration was applied twice to a scratch Postgres.
- **Runbook:** the cron-job.org configuration and its verification are in `docs/ops/readiness/halt-watchdog-cron.md`.

### Checks run after this round

- Foundry: 292 pass, 0 fail (21 suites).
- Slither: 0 untriaged results on two runs. The re-hashed `OperatorRecovery` and router results were triaged.
- Server suite: 4,055 pass, 0 fail. Typecheck and eslint on the changed files: clean. Frozen-model check: pass.
- Fork rehearsals: v3 24 of 24; deployed stack 21 of 21 (`lifecycle-rehearsal.md` §6).
- Deploy simulation against Arc mainnet: all script checks pass; 6,009,082 gas.

The external third-party audit remains mandatory before live activation.

## Fixes, in order

1. **F-1 needs a new router, so a redeploy is the owner's step.** Make one operator-only call that initializes the pool (or corrects an empty pool's price) and seeds **inside the same unlock**. Also pass `sqrtPriceMin/Max` (or `amount0Max/amount1Max`) on every seed and top-up, checked against `slot0`. On the server:
   - catch only `PoolAlreadyInitialized`;
   - read `slot0` and refuse on a mismatch;
   - optionally gate `beforeInitialize` to the registry operator. That is a hook change, which means new pools.
2. **F-2:** write `funded_at` from the creation result in `upsertMarketRows`, or create the row before `settle`. Add a combo funded flag. Add a real-store test.
3. **F-3:** send voids through the same gate as resolves:
   - a fresh slate;
   - the second source agrees, or at least does not contradict;
   - a postponed status persists for N passes;
   - a dispute window that an operator hold can stop.
4. **Then:** F-7 (count the router's own position), F-4 (store the winner with the window), F-5 (never leave PENDING on a single-source pass), F-8 (FINAL is one-way), F-9 (store `poolId` as soon as it is known; a time budget for each pass), F-13 (check receipt status), F-15 (a seeder-only allowlist of address plus function).
5. **Owner decisions:** F-10 (a combo budget), F-11 (an IP in the audit row, a second key or a delay), F-17 (accept the risk, or add a time-locked recovery address).

## Circle Gas Station (item 2 of the owner's request)

Circle's current documentation (Gas Station → Policy management) lists these policy settings:

- network;
- default;
- maximum spend per day;
- maximum spend per transaction;
- maximum operations per day;
- blocked addresses.

**There is no allowed-contracts list**, so there is nothing to add the router to.

Console check of policy `93ca4d05…`: _pending the owner's sign-in_.

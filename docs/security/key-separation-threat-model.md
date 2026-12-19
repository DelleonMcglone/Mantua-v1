# Settlement keys: threat model and separation plan (Track A5)

Written 2026-12-16 for the strategy gap analysis
(`docs/strategy/quant-and-market-infrastructure-gap-analysis.md`, Track A).
This is a plan only. No key, contract, role or environment variable was
changed to write it. Every step below needs the owner, and any contract
change needs an independent security review first.

## 1. Today

One externally owned account does five jobs on Arc:

| Job                                     | Where                                                                    | Power                                         |
| --------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------- |
| Resolver `signer`                       | `contracts/src/markets/Resolver.sol` (`onlyAuthorized`)                  | freeze, resolve, void any market              |
| Resolver `operator`                     | same (`onlyOperator`)                                                    | rotate the signer, also `onlyAuthorized`      |
| Dynamic market hook operator and keeper | `server/src/lib/v4-contracts.ts` (`operator` = `keeper` = `0x4EF8…12C3`) | fee inputs, pause                             |
| Market creator and seeder               | `server/src/lib/sports/markets-onchain.ts`                               | creates markets, seeds and reclaims liquidity |
| Server hot key                          | `MARKET_SIGNER_PRIVATE_KEY` in Vercel (`server/src/env.ts`)              | all of the above, from any server instance    |

Resolution is a plain contract call from that address. Nothing binds a
resolution to a rule hash, a chain, an evidence bundle or a nonce, and the
D-104 dispute window is enforced by the server, not on chain (security
review I-02).

Related exposures fixed or reduced in Track A:

- A1: the manual override, hold and release now need `RESOLUTION_OPS_KEY`,
  no longer the `CRON_SECRET` that cron-job.org and GitHub Actions hold.
- A2: one settlement run at a time (lease), and a read-only database vs
  chain reconciliation report.
- A3: a market is never settled by the server under terms it did not open
  with.

## 2. Threats

| #   | Threat                                          | Today's result                                                                                                                   | Detect                                                                               |
| --- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| T1  | Hot key leaked (Vercel env, logs, a dependency) | Attacker freezes and resolves any market wrongly in two transactions, with no on-chain delay; can also move fee inputs and pause | `Resolved` events with a caller and no matching `resolutions` row; A2 reconciliation |
| T2  | Server compromised (code or env)                | Same as T1, plus the server's own gates are bypassed                                                                             | Same                                                                                 |
| T3  | Wrong outcome from the single feed (ESPN)       | Settles wrongly after the dispute window unless an operator holds it                                                             | Correction monitoring (not built, D3)                                                |
| T4  | Operator mistake through the override           | Wrong market settled; audited                                                                                                    | Audit log, A2                                                                        |
| T5  | Key lost                                        | No settlement, no rotation (operator is the same key)                                                                            | Settlement stops                                                                     |

T1 and T5 are the worst: one secret is both the thing to protect and the
only way to recover.

### Added after the independent review (2026-12-17)

| #   | Threat                                                             | Result after the fixes                                                                                                                                                                                              | Detect                                                                       |
| --- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| T6  | Keeper key stolen: writes LIVE after FINAL to reopen trading (F-8) | The halt watchdog pauses every finished game's pool through the operator on the same tick; the keeper key cannot unpause. Residual: seconds between FINAL and the pause. The on-chain fix needs a redeploy (owner). | `haltWatchdog` in the live-sync result; `MarketUpdated` after FINAL on chain |
| T7  | Someone else's liquidity stands in for the seed (F-7)              | Closed: "funded" reads only the seeder router's own position                                                                                                                                                        | Rehearsal 3d                                                                 |
| T8  | One feed down, settlement drops to the other (F-5)                 | Closed for two-feed leagues: the pass holds, and after the timeout a person settles through the audited override. One-feed leagues stay single-source by configuration                                              | `resolution_reviews` in `PENDING_RECONCILIATION` / `MANUAL_REVIEW`           |
| T9  | A corrected winner settles on an old dispute window (F-4)          | Closed: the window is keyed on the outcome and restarts on a change; holds carry over                                                                                                                               | Review history "winner changed"                                              |

### Added after the second remediation round (2026-12-17, branch `fix-review-remaining`)

| #   | Threat                                                                      | Result after the fixes                                                                                                                                                                                                                                                                                                               | Detect                                                      |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| T10 | `RESOLUTION_OPS_KEY` leaked, or an automation misused (F-11)                | An override now needs the owner's offline signature over the exact market, action, outcome, evidence hash, nonce and window. It also waits a review delay, can be used once, and refuses an owner address that is a server key. The ops key alone settles nothing. Residual: the owner's own machine while the keystore is unlocked. | `override proposed` audit rows; refusals logged as failures |
| T11 | Circle seeder wallet lost or compromised (F-17)                             | **Not yet in force.** `OperatorRecovery` is prepared and tested, not deployed. Today the operator is still one wallet. Once moved: the offline recovery key pauses and locks at once, and replaces the primary after 72 hours.                                                                                                       | `EmergencyPaused`, `ChangeInitiated` events                 |
| T12 | Server env leaked: the seeder signs arbitrary calls (F-15)                  | The seeder's Circle writer now refuses anything outside its own address and function list. A USDC `transfer`, an approval to a stranger and role changes are refused. Residual: Circle's entity secret can sign for every wallet in the entity outside this code (F-18).                                                             | `SeederTargetRefusedError` in logs                          |
| T13 | Settlement or money records rewritten by a bug or an injected query (F-16)  | `resolutions` is insert-only. Reviews are never deleted. The ledgers refuse TRUNCATE (migration 0086). Residual: the database owner role can drop a trigger. A separate migration role is an owner action.                                                                                                                           | Postgres errors in logs                                     |
| T14 | Combos drain the seeder's capacity (F-10)                                   | Combos have their own allocation, zero by default. The global limits still apply to both allocations. No combo market is created on chain while the allocation is zero.                                                                                                                                                              | `allocation_limit` refusals                                 |
| T15 | A crashed pass blocks capital, or two passes overlap (F-9, F-14)            | The capital lease is renewed on each reservation, and a pass that lost its lease commits nothing more. A row without a pool id heals from the chain. The resolution lease is released only when the response finishes, and an operator hold set mid-pass stops the submit.                                                           | `lease_lost` refusals; `seeder_commitment_unverified`       |
| T16 | A reverted transaction counted as success (F-13)                            | The raw-key writer, the keeper and agent commerce check `receipt.status`.                                                                                                                                                                                                                                                            | keeper failures                                             |
| T17 | A failed reclaim marked done (F-12)                                         | It stays committed with what came back so far, raises `seeder_reclaim_incomplete`, and the next pass retries.                                                                                                                                                                                                                        | that alert                                                  |
| T18 | The halt watchdog fails silently or is starved by live-sync (F-8 follow-up) | It pages `halt_watchdog_blocked` or `halt_watchdog_failed` (critical). It also has its own route, which answers 500 on any alert, with a daily Vercel cron as a backstop. Residual: the 5-minute cadence needs the owner's cron-job.org job.                                                                                         | the alerts; the route's status                              |

### Added in the third round (2026-12-16, branch `f8-f17-stack-v3`, v3 stack prepared, not deployed)

| #             | Threat                                                                                          | Result with v3 deployed                                                                                                                                                                                                                                                                       | Detect                                          |
| ------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| T6 (revised)  | Keeper key stolen: reopens a finished game                                                      | Closed on chain: finished states are one-way, so no keeper write can reopen a pool. The keeper can still end games early, and only the recovery key can replace it, after 72 hours. Until v3 is deployed, T6 above stands                                                                     | `TerminalState` reverts; `MarketUpdated` events |
| T11 (revised) | Circle seeder wallet lost or compromised                                                        | The recovery key pauses and locks at once. While locked, nobody can move the seed, unpause, register pools or set the keeper. After 72 hours the recovery key replaces the primary, and the router pays the new one. Residual: the split complements in the lost wallet (bounded by exposure) | `EmergencyPaused`, `ChangeInitiated`            |
| T19           | Recovery key stolen                                                                             | It can pause everything at once, and after 72 hours replace the primary and so take the seed. The owner's copy, or the primary while unlocked, can cancel. A cancel race ends in a paused stack, with no funds taken while the owner keeps cancelling                                         | `ChangeInitiated`, `ChangeCancelled`            |
| T20           | Halt watchdog silently stops                                                                    | `halt_watchdog_stale` after 15 minutes; critical with funded markets, and the probe pages                                                                                                                                                                                                     | the alert                                       |
| T21           | One Circle credential reaches the customer wallets, the seeder and the settlement signer (F-18) | Open. Options and costs in `circle-credential-isolation.md`; separate seeder and settlement entities recommended before the v3 deploy                                                                                                                                                         | none beyond the seeder capital alerts           |

## 3. Target separation

| Role                                      | Holder                                                                                                            | Why                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Resolver `operator` (rotates the signer)  | Owner-held key or a 2-of-3 multisig, offline                                                                      | Recovery survives a server compromise                 |
| Resolver `signer` (freeze, resolve, void) | A managed signing key (Circle developer-controlled wallet, or a cloud KMS), called only by the settlement service | The raw key never sits in an env var                  |
| Hook keeper (fee inputs)                  | Its own key, separate from the signer                                                                             | A fee key leak cannot settle markets, and the reverse |
| Market creator and seeder                 | Its own funded key                                                                                                | Holds operating USDC; no settlement power             |

## 4. Steps, in order

1. Inventory: confirm on chain which address holds each role today
   (read-only calls to `Resolver.signer()`, `Resolver.operator()`, the hook
   operator and keeper). Record them here.
2. Move the Resolver `operator` to an owner-held key or multisig
   (`setOperator` is two-step). No server change. This alone fixes T5 and
   limits T1 to "settle wrongly until rotated".
3. Give the keeper its own key (hook `operator` call; check whether the hook
   allows it without a redeploy).
4. Give creation and seeding their own key, and change the server to use it
   for those paths only (`markets-onchain.ts`).
5. Move the signer to a managed key. The server already sends Arc
   transactions through Circle (`server/src/lib/circle/execute.ts`), so a
   developer-controlled wallet with a policy restricted to the Resolver is
   the likely route; check its signing latency against the sweep.
6. Later, and only with a contract review: signed attestations bound to
   chain id, contract, market id, outcome, rule hash (A3) and a nonce, and
   an on-chain delay between freeze and resolve.

Each step is reversible by the operator until step 6. Test each on the
rehearsal path first (Stage 3 plan, D-169..D-176).

## 5. Owner answers (D-187, 2026-12-16)

- Resolver operator: a single offline owner key, the deployer key
  (`0x4EF8…12C3`), used only to rotate the signer. No multisig.
- Signer: a Circle developer-controlled wallet, limited to the Resolver.
  No cloud KMS. Circle cannot scope a Gas Station policy to a contract, so
  the limit is enforced by the server (§6, step 2).
- Signed attestations (step 6): after an independent contract review.
- Settlement delay on the Circle signing path: measured when the server
  path was built (§6).

## 6. Switching settlement to the Circle signer (D-187)

The server path is built (`server/src/lib/sports/circle-resolution-signer.ts`,
wired in `liveResolutionSubmitter`). With `RESOLUTION_SIGNER_WALLET_ID` and
`RESOLUTION_SIGNER_ADDRESS` set, freeze, resolve and voidMarket go through
the Circle wallet, only to the Resolver. Each call is simulated from the
wallet's address first and counts only on a confirmed receipt. The raw key
is never used for settlement while these are set. Until
`Resolver.signer()` is the wallet's address, every settlement call is
refused with the reason, and nothing is sent.

In order:

1. `npm run resolution:create-circle-signer -w @mantua/server` creates one
   SCA wallet on Arc in the configured wallet set and prints its id and
   address. It refuses if a wallet is already configured.
2. No console change. Circle's Gas Station cannot limit sponsorship to a
   contract or a wallet: a network has one default policy, only the
   default sponsors, and its only settings are spend limits and a list of
   blocked addresses (Circle policy-management docs, read 2026-12-16). The
   settlement wallet shares policy `93ca4d05…` and its daily limits with
   the agent wallets. The Resolver-only limit is the server's: the
   submitter calls only the Resolver, and the allowed-target check refuses
   anything Circle is asked to call outside the known contracts.
3. Set both variables in Vercel production and redeploy.
4. The owner calls `setSigner(<wallet address>)` from the operator key
   (`0x4EF8…12C3`), on the rehearsal path first.
5. `npm run resolution:circle-signer-check -w @mantua/server` must show
   "Circle can settle." It is read-only: it shows the Resolver's roles, the
   Circle wallet, readiness, and how long recent Circle contract calls on
   Arc took to confirm.

Step 1 done 2026-12-16: the Circle settlement wallet is
`c6101645-663b-5723-80c4-64e29d9b0f62`, address
`0x3a287d9f20ea73b5a4f03ccb08663dd89c030786` (SCA on Arc, wallet set
`ef36d9d9…`). The check sees it and reports only that `setSigner` is
still to do.

Step 4 done 2026-12-16, after a fork rehearsal (signer changed, operator
unchanged, the wallet passes the permission check, others are refused):
the owner signed `setSigner(0x3a28…0786)` from the operator key, tx
`0x393ec6a8adf105e3416a1b3f8094c1b81d16015872085194b8d112a2c1916cfb`, Arc
block 36737205. The check then reported "Circle can settle."

Measured 2026-12-16 with the check: the one completed Circle contract call
on Arc confirmed 3.0 s after it was created. The sweep sends settlement
calls one after another and waits up to 90 s for each receipt.

## 7. Keeper and seeder keys (D-188)

The keeper uses `KEEPER_PRIVATE_KEY` and skips every tick until the
registry's `keeper()` is that key's address. The seeder is a Circle wallet
(`SEEDER_WALLET_ID`, `SEEDER_ADDRESS`) used for creation, registration,
seeding, reband and reclaim. It calls only the markets contracts, each
simulated first, and counts a call only on a confirmed receipt.

In order, each checked with `npm run markets:key-check -w @mantua/server`:

1. Generate the keeper key: Keychain service `mantua-keeper-key`, Vercel
   sensitive.
2. `npm run markets:create-circle-seeder` and set both seeder variables in
   Vercel.
3. Rehearse on an Arc fork: `setKeeper(keeper)`,
   `proposeOperator(seeder)`, `acceptOperator()` from the seeder.
4. The owner sends `setKeeper` and `proposeOperator` from the deployer key.
5. `npm run markets:accept-registry-operator` (the seeder accepts, through
   Circle).
6. Fund the keeper with gas USDC and the seeder with operating USDC.

**Status, 2026-12-16 (steps 1–5 done, step 6 half done):**

| Step              | Result                                                                                                                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Keeper key     | `0xcC42C2E5D269708E8263bf28c9b8Ba4Ae104D6b0`; Keychain `mantua-keeper-key`; Vercel `KEEPER_PRIVATE_KEY` (sensitive)                                                                                              |
| 2. Seeder wallet  | Circle `945b8940-aa65-5b57-9fc9-4c5f7332074a`, address `0x77cb5d60837fbbcb0d7ea2fcb4c36ffab26781ba`                                                                                                              |
| 3. Fork rehearsal | All three calls succeeded; the seeder then registered a pool; the old key's `updateMarket` reverted `NotKeeper`                                                                                                  |
| 4. Owner's calls  | `setKeeper` tx `0x0988e8e6a31b3a478b35916d2b354fcdf382a304fd237015503d4b4529c0dfbd` (block 36741375); `proposeOperator` tx `0xb523641c7a07d3d9608fe9e36cfa2d29f507cce843135d9ccf01457fec05ee28` (block 36741408) |
| 5. Seeder accepts | `acceptOperator` through Circle, tx `0xc032d82c84488f1c0b1949b4b32e940ac8393c1a63aff39f03a3e3ab376917e2`                                                                                                         |
| 6. Funding        | Keeper: 1 USDC, tx `0xaf03b27fe5f48beb1f57bfb2a2070dd6f10d5ae381080c254f69399a29f8f30f`. Seeder: not yet                                                                                                         |

`markets:key-check` passes: keeper ready, seeder ready.

On mainnet, calls simulated from the deployer key now fail. Its
`registerPool` and `setKeeper` revert `NotOperator` (`0x7c214f04`), and its
`updateMarket` reverts `NotKeeper` (`0xf512b278`).

`SEEDER_WALLET_ID` and `SEEDER_ADDRESS` are **not** set in Vercel. The
owner chose (2026-12-16) to set them only after the seeder holds its
operating USDC. With them set and no funds, every sweep would create and
open markets that it cannot seed, and would spend the shared Gas Station
limits doing so.

To turn the seeder on, in order:

1. Fund the seeder.
2. Set both variables in Vercel.
3. Redeploy.
4. Run `markets:key-check`.

## 8. Seeder capital engine (D-189)

Every action that spends the seeder's USDC (create and seed, top-up, reband)
goes through one engine, `server/src/lib/seeder-capital/`. Reclaim goes
through it too, to record what came back. It **holds no key and adds no
signing authority**. It decides whether the seeder's existing writer
(section 7) may send. Wallet roles, settlement safeguards and the frozen
forecasting models are unchanged.

**Off until the owner turns it on.** With `SEEDER_LIVE` unset (production
today), every pass is blocked and nothing is committed. The seeder
variables are also unset, so there is no writer. Activation needs the
independent security review, then the owner's explicit authorization.

### What it enforces

| Threat                                       | Control                                                                                                                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spending money the wallet does not have      | Reads the balance at one block: the ERC-20 view and the native view (cut to 6 decimals) must agree, and the block must be under 120 s old. It checks before the pass and again just before each reservation. Any failure refuses.                                                     |
| Draining the wallet to zero                  | `SEEDER_MIN_RESERVE_USDC` (default 10) is never committed.                                                                                                                                                                                                                            |
| Runaway deployment                           | `SEEDER_MAX_ACTIVE_MARKETS` (10), `SEEDER_DAILY_DEPLOY_USDC` (100) and `SEEDER_MAX_EXPOSURE_USDC` (200), checked for each market before any send.                                                                                                                                     |
| Two jobs committing the same capital         | One pass per chain at a time, under the `seeder-capital:<chain>` job lease (row TTL, safe through Neon's pooler). Reservations are rows: in-flight capital counts as spent for every later decision.                                                                                  |
| The same market funded twice                 | A partial unique index allows one live seed commitment per market. A market already funded is skipped; one in flight or unverified is refused.                                                                                                                                        |
| A market tradable before its liquidity is in | `markets.funded_at` is set only when the pool's liquidity reaches the seed target with no error. Until then, buys are refused (`MarketUnfundedError`; sells still exit). Combo buys are refused until the combo pool is at its target (read on chain; unreadable counts as unfunded). |
| An outcome nobody can confirm                | A receipt timeout, an unreadable balance after the work, or an outcome no simulation decided is marked `unverified`. Its capital stays counted. Any `unverified` older than 2 h blocks new funding until reconciled or resolved by the owner.                                         |
| Circle Gas Station exhausted                 | Recognised from Circle's error. It stops the pass, sets a cooldown (`SEEDER_GAS_COOLDOWN_MINUTES`, default 60) and raises a critical alert.                                                                                                                                           |
| A crash mid-pass                             | The next pass reconciles. A reservation older than 15 min becomes committed and funded if its pool is at target on chain; otherwise it becomes `unverified` and alerts.                                                                                                               |
| Something moved money outside the engine     | Each pass compares the balance with the last snapshot, adjusted for flows recorded since. A difference raises `seeder_unexplained_balance_change`.                                                                                                                                    |

**Fail closed.** If the lease, the database, the RPC or a transaction state
cannot be read, the engine refuses or blocks; it never proceeds.
Reclaim still runs while blocked, because it only returns capital.

### Controls (owner)

```bash
npm run seeder:capital -w @mantua/server -- status
npm run seeder:capital -w @mantua/server -- report 30
npm run seeder:capital -w @mantua/server -- pause "reason"
npm run seeder:capital -w @mantua/server -- resume
npm run seeder:capital -w @mantua/server -- resolve <commitment-id> failed|committed "what the explorer shows"
```

`SEEDER_CAPITAL_PAUSED=1` is the same pause through the environment, for
use when the database is unreachable. These alerts appear at
`/api/ops/alerts` and in the structured log (`event: "alert"`):
`seeder_balance_low`, `seeder_balance_unverified`,
`seeder_commitment_unverified`, `seeder_gas_station_exhausted`,
`seeder_partial_funding`, `seeder_unexplained_balance_change` and
`seeder_paused`.

### Priority

When capital is short, games are funded whole (every market of a game, or
none) in this order:

- league weight (`SEEDER_PRIORITY`; the default is NFL 3, others 1, and 0
  excludes a league);
- a 24 h half-life on time to start;
- a bonus for a ranked team or a national broadcast;
- demand: paper positions on the game in the last 7 days.

Research, agent analysis and simulated (paper) trading do not depend on
funding. Paper trading falls back to outside prices for an unfunded market,
and research finds games without a market in the stored schedule.

### Records

These are in `seeder_capital_commitments`, `seeder_capital_snapshots` and
`seeder_capital_controls` (migration 0083, additive):

- capital reserved, spent and returned for each market;
- gas used;
- the balance seen on each pass.

The `report` command derives:

- utilization;
- market volume (from `market_fills`);
- operating cost;
- realized P&L;
- liquidity efficiency.

### Not covered

- A compromised seeder wallet. Circle's policy and the seeder's own
  address-and-function call policy (review F-15) remain the controls; the
  engine runs in the same server. The operator recovery contract (F-17)
  would add an offline way back, once the owner approves deploying it.
- A wrong pool target. The seed math is unchanged from before D-189.
- Exact per-market P&L when USDC reaches the seeder from outside during a
  reclaim. Returns are measured as the balance change around each market;
  an outside transfer at that moment is counted as returned, and the next
  pass's unexplained-change check does not catch it.

## 9. Seed liquidity custody (R-1)

Found by the 2026-12-17 fork rehearsal: seed liquidity held by v4's public `PoolModifyLiquidityTest` could be withdrawn by anyone. The fix is `SeederLiquidityRouter`. Only the registry's current operator (the seeder) can change its positions, so custody of the seed follows the registry operator role. It is designed and tested, and not yet deployed; until it is, the server seeds nothing. See `docs/security/seeder-liquidity-router.md`.

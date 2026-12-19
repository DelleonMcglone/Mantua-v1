# Production activation checklist: funded markets on Arc

Every box needs evidence: a link, a command output or a signed line. "Owner" means the owner does it or signs it; nothing marked owner is done by an agent.

## Status on 2026-12-19 (founder decisions D-192)

`SEEDER_LIVE` is not set, the seeder holds 0 USDC and no market exists on chain (`marketCount()` is 0). Each box below carries one of three marks:

- **Verified**: checked on the date shown, with the evidence in the line;
- **Pending**: a technical step that is not done or could not be checked yet, with the reason;
- **Founder**: only the founder can do or sign it.

| Mark     | Count | What is left                                                                                                                                                                                         |
| -------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verified | 7     | nothing, except that the fork rehearsals and the role read-back are repeated on the activation commit and after the F-18 move                                                                        |
| Pending  | 6     | the per-role Circle credentials in the server; the production `status` and `key-check` runs; the watchdog heartbeat and paging drill; last week's NFL dual-source rows; the non-NFL weights once set |
| Founder  | 13    | the external review; the two Circle entities and role moves; the override and recovery keys; the drills; alert paging; the Circle console check; the limits, the funding and the switch              |

Section D is checked only after activation, so its boxes carry no mark. Also outside this list: the GitHub Actions billing interruption must be resolved before activation (D-192.10). It has stopped CI three times (2026-11-25, 2026-11-29, 2026-12-19).

Activation order: the external review and the F-18 move first; then the drills and rehearsals on the activation commit; then section C, each step on the founder's explicit authorization.

## A. Before anything is set

- [ ] **External third-party security review done (mandatory, owner decision 2026-12-17).** The internal independent reviews (`independent-review-2026-12-17.md`) do not replace it. Scope in `security-review-package.md`. Every finding is closed, or accepted in writing by the owner. No external review has been done to date. _**Founder** (2026-12-19): D-192.1 confirms it stays mandatory. Not started; the founder chooses and engages the reviewer._
- [x] PRs #492 (unfunded markets refused) and #493 (audit A-2 to A-5) merged, and their migrations (0084) applied. Check: the Vercel build log shows "migrations applied successfully". _**Verified** (2026-12-19): both merged 2026-12-17; the production build log of 02:57 UTC shows "migrations applied successfully" (all 90 migrations, through 0089)._
- [ ] `npm run seeder:capital -w @mantua/server -- status` against production prints reserve, limits, live = no, paused = no, and no unverified commitments. _**Pending** (2026-12-19): needs the production environment, which the agent may not read. Run it when the limit variables are set (section C); no `SEEDER_\*` variable exists in production today.\_
- [x] On-chain roles match `security-review-package.md` §3. Read them with `cast call`: _**Verified** (2026-12-19): read at block 37,111,498. Resolver signer `0x3a28…0786` (Circle signer); Resolver operator the deployer; registry operator `OperatorRecovery` `0xeA71…de21` with primary `0x77Cb…81ba` (seeder) and no pending operator; registry keeper `0xcC42…D6b0`; factory and Resolver point at each other; `marketCount()` 0. Re-read after the F-18 entity move (D-192.2), which changes the seeder and signer addresses._
  - Resolver signer = the Circle signer;
  - registry operator = the seeder (with v3: the `OperatorRecovery`, whose primary is the seeder);
  - registry keeper = the keeper.
- [ ] `npm run markets:key-check -w @mantua/server` on production shows the keeper, seeder and signer as three different addresses. _**Pending** (2026-12-19): on chain the keeper, seeder and signer are three different addresses (previous box). The script itself needs production secrets and `SEEDER_WALLET_ID`, which is not set; run it with section C._
- [ ] The kill-switch drill (incident runbook §13) was run in the last 30 days, and the seeder pause drill was run once (see `emergency-shutdown.md`, step S1). _**Founder** (2026-12-19): D-192.4. Neither drill has a recorded run in the last 30 days._
- [ ] Alerts reach a person: `/api/ops/alerts` is watched, and the `seeder_*` and `halt_watchdog_*` alerts are routed (`monitoring-plan.md`). _**Founder** (2026-12-19): D-192.4. The probe answers 200 with no critical alert, and cron-job.org failure and recovery emails were proven on the watchdog job (`halt-watchdog-cron.md`). Not proven: that the uptime monitor pages a person on a 503 from the probe._
- [ ] The fork rehearsal (`lifecycle-rehearsal.md`) passes on the main commit being activated. It has 21 checks on the deployed stack, including the review's attacks: 3d (F-7) and 6e (F-8), and 24 on v3 (`lifecycle:fork-rehearsal:v3`), including the recovery checks R1, R2 and R4. Last run: 21 of 21 and 24 of 24 on 2026-12-16 (§6). _**Verified** (2026-12-19): on main `5d8d044b`: deployed stack 21 of 21 (fork block 37,111,682) and v3 mode 24 of 24 (fork block 37,111,828); `lifecycle-rehearsal.md` §8. **Run both again on the exact activation commit**, which will be later than this one._
- [ ] The internal review's findings are fixed (`independent-review-2026-12-17.md`): F-1 to F-16, plus F-18's confirmed weakness (the schedule freshness stamp). Three items are left to the owner:
  - **F-8 on chain and F-17 recovery:** both are in the v3 stack, tested (Foundry 292 tests; fork rehearsal v3 24 of 24), **deployed 2026-12-19** and configured (`docs/security/market-stack-v3-manifest.md`). Left for the owner: the recovery key needs about 0.01 USDC for gas before any emergency use. The Gas Station policy needs no change: it has no contract list (manifest §5). _**Founder** (2026-12-19): the recovery key holds 0 USDC today._
  - **F-18 Circle scope:** the entity secret signs for every wallet in the entity. **Decided (D-192.2): separate seeder and settlement entities; the shared-credential risk is not accepted.** This box stays open until both new entities exist, the roles are moved on chain (`ReplacePrimary`, 72 hours, for the seeder; `setSigner` for the signer) and the server holds one credential per role (`docs/security/circle-credential-isolation.md` §8). _**Founder** for the Circle accounts and the two on-chain changes; **Pending** for the server change._
- [x] Migrations 0085 to 0088 are applied: `dispute_window_outcome`, the settlement record guards, `seeder_capital_commitments.scope` and `override_authorizations`. Check: the Vercel build log shows "migrations applied successfully". _**Verified** (2026-12-19): production build log, 02:57 UTC: "migrations applied successfully"._
- [ ] **Owner override key (F-11).** The owner created the offline keystore and set its public address as `OVERRIDE_OWNER_ADDRESS` in Vercel. One override was proposed, signed and executed end to end on a fork or staging (`settlement-override.md`). Until then, manual overrides are closed. _**Founder** (2026-12-19): D-192.3 and D-192.4. `OVERRIDE_OWNER_ADDRESS` is not set in production, so manual overrides are closed. The founder creates the keystore and signs the rehearsal; the agent prepares the fork run and never sees the key._
- [x] **Combo allocation (F-10).** `SEEDER_COMBO_*` is unset in production, so real combo liquidity is zero. `seeder:capital status` shows the combo allocation as 0. _**Verified** (2026-12-19): no `SEEDER_COMBO_\*`variable exists in production (names listed, values not read), and the engine parses the combo allocation as 0 markets, 0 USDC. The`status` line is checked with section C.\_
- [ ] **Halt watchdog cadence.** The cron-job.org job in `halt-watchdog-cron.md` §1 calls `/api/cron/halt-watchdog` every 5 minutes with the cron secret (an owner action; free), and its failure, recovery and auto-disable notices go to the owner. The verification in §4 was done, with its date recorded here. The daily Vercel cron is only a backstop. _**Pending** (2026-12-19): job 9114152 runs every 5 minutes and answers 200; the failure-mail drill passed and the founder confirmed both emails. Open: §4 step 2 (the heartbeat, D-192.4) and step 4 (the paging drill); both need the operator signer, so they follow section C._
- [ ] **Watchdog dead-man's switch.** Migration 0089 (`ops_heartbeats`) is applied, and `/api/ops/alerts` shows no `halt_watchdog_stale`. After `SEEDER_LIVE=1`, a stale watchdog is critical and the alert probe pages. _**Pending** (2026-12-19): migration 0089 is applied and the probe shows no critical alert. The heartbeat cannot move until the operator signer is configured (a "disabled" run does not count), so the check is repeated after section C._
- [x] The configured `seederLiquidityRouter` is router v3 (`0x6E77BC024D7e2a8bc0E5E5C489Fa128C07a1C258`). Router v1 (`0xbAB0…710e`) and router v2 (`0xcC4e…05A3`) hold nothing. _**Verified** (2026-12-19): the server names router v3. Routers v1, v2 and v3 each hold 0 USDC. A scan of blocks 36,754,450 to 37,111,590 (from v1's deployment) found no log from v1 or v2 and no PoolManager `ModifyLiquidity` with either as sender: neither ever held a position._
- [ ] v3: the recovery key is held offline in two copies (owner); `registry.operator()` is the `OperatorRecovery`; `recovery.primary()` is the seeder; `router.seeder()` equals it; and `/api/ops/alerts` shows none of `operator_recovery_locked`, `operator_recovery_change_pending`, `operator_recovery_seat_moved` or `operator_recovery_unreadable`. _**Founder** (2026-12-19): chain part verified: `registry.operator()` is the `OperatorRecovery`, `recovery.primary()` and `router.seeder()` are the seeder, delay 259,200 s, not locked, and the probe shows none of the four alerts. Open: the founder confirms the two offline copies of the recovery key._

## B. Settlement readiness

- [ ] NFL: `SPORTRADAR_API_KEY` is set in production (it is, as of 2026-12-17) and the last week's NFL finals show both sources agreeing (`resolution_reviews`, policy `dual-source`, state `VERIFIED`). _**Pending** (2026-12-19): the key is set in production. The last week's `resolution_reviews` rows were not read (production database)._
- [x] G5 (the NFL fails open to one source) is fixed by review F-5: with a feed down, a two-feed league holds settlement. The owner knows that an outage now waits for a person (the audited override) rather than settling on one feed. _**Verified** (2026-12-19): accepted by the founder, D-192.5._
- [ ] Non-NFL leagues are at weight 0 in `SEEDER_PRIORITY` (G1). A non-NFL league is funded only after it has a second source. _**Pending** (2026-12-19): D-192.6 confirms the rule. The proposed `SEEDER_PRIORITY` has weight 0 for every league but the NFL; it is not set in production yet (section C)._
- [ ] `RESOLUTION_OPS_KEY` is in the owner's Keychain (`mantua-resolution-ops-key`), and the owner-signed override path (F-11) was tried on a fork or staging. _**Founder** (2026-12-19): the key is set in production and in the Keychain; the override rehearsal is the founder's (D-192.4)._
- [ ] The Circle signer wallet calls only the Resolver. This limit is enforced on the server (D-187): Circle's Gas Station cannot scope a policy to a contract or a wallet, so there is nothing to set in the console. Check in the console only that policy `93ca4d05…` is active and that no Mantua contract or wallet is on its blocked-addresses list. _**Founder** (2026-12-19): the Circle console needs the founder's sign-in. After the F-18 move each entity has its own policy to check._

## C. Capital (owner)

- [ ] The limits in `seeder-config-proposed.md` are set in Vercel production. `SEEDER_LIVE` is NOT set yet. _**Founder** (2026-12-19): approved in D-192.8, subject to the verification now recorded in `seeder-config-proposed.md` ("Verified meaning"). With these limits and 100 USDC the engine funds 2 games (4 markets, about 49 USDC), not 4 (finding L-1). The founder kept the limits on that understanding on 2026-12-19, so the approval's condition is met. Not set._
- [ ] `MARKET_SEED_USDC` in production is confirmed (10,000,000 = 10 USDC a market is assumed). _**Founder** (2026-12-19): 10 USDC approved (D-192.8). The variable exists in production as a sensitive value the agent cannot read; the schema caps it at 50 USDC. The founder confirms the value in Vercel._
- [ ] Owner: send 100 USDC to the seeder `0x77cb5d60837fbbcb0d7ea2fcb4c36ffab26781ba`. `status` shows the balance and a snapshot. _**Founder** (2026-12-19): approved in D-192.9 only after every blocking box passes. Not sent; the seeder holds 0 USDC. The address changes with the F-18 move._
- [ ] Owner: set `SEEDER_LIVE=1`, then redeploy. Record the time. _**Founder** (2026-12-19): needs separate, explicit founder authorization (D-192). Not set._

## D. First 24 hours

- [ ] The live-sync result shows `haltWatchdog` as an object, not "disabled (no operator signer)". After the first game ends, its pool is paused on chain (`marketState(poolId).paused` is true) (review F-8).
- [ ] The first pass funds at most 8 markets and 80 USDC. Every commitment is `committed` and every market has `funded_at`.
- [ ] The seeder's balance change equals the sum of the commitments (no `seeder_unexplained_balance_change`).
- [ ] A buy on a funded market works. A buy on an unfunded one returns 503 `MARKET_UNFUNDED`.
- [ ] After the first game ends: the market resolves with both NFL sources agreeing, then the seeder reclaims, and the commitment becomes `reclaimed` with `returnedRaw`.
- [ ] `seeder:capital report 1` matches the explorer.
- [ ] Every finished market's seed is reclaimed within 14 days (the halt watchdog stops watching resolved pools after that, review F-8).

If any box in D fails: `emergency-shutdown.md`, step S1, then investigate.

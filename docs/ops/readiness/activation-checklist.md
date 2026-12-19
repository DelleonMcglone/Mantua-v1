# Production activation checklist: funded markets on Arc

Every box needs evidence: a link, a command output or a signed line. "Owner" means the owner does it or signs it; nothing marked owner is done by an agent.

## A. Before anything is set

- [ ] **External third-party security review done (mandatory, owner decision 2026-12-17).** The internal independent reviews (`independent-review-2026-12-17.md`) do not replace it. Scope in `security-review-package.md`. Every finding is closed, or accepted in writing by the owner. No external review has been done to date.
- [ ] PRs #492 (unfunded markets refused) and #493 (audit A-2 to A-5) merged, and their migrations (0084) applied. Check: the Vercel build log shows "migrations applied successfully".
- [ ] `npm run seeder:capital -w @mantua/server -- status` against production prints reserve, limits, live = no, paused = no, and no unverified commitments.
- [ ] On-chain roles match `security-review-package.md` §3. Read them with `cast call`:
  - Resolver signer = the Circle signer;
  - registry operator = the seeder (with v3: the `OperatorRecovery`, whose primary is the seeder);
  - registry keeper = the keeper.
- [ ] `npm run markets:key-check -w @mantua/server` on production shows the keeper, seeder and signer as three different addresses.
- [ ] The kill-switch drill (incident runbook §13) was run in the last 30 days, and the seeder pause drill was run once (see `emergency-shutdown.md`, step S1).
- [ ] Alerts reach a person: `/api/ops/alerts` is watched, and the `seeder_*` and `halt_watchdog_*` alerts are routed (`monitoring-plan.md`).
- [ ] The fork rehearsal (`lifecycle-rehearsal.md`) passes on the main commit being activated. It has 21 checks on the deployed stack, including the review's attacks: 3d (F-7) and 6e (F-8), and 24 on v3 (`lifecycle:fork-rehearsal:v3`), including the recovery checks R1, R2 and R4. Last run: 21 of 21 and 24 of 24 on 2026-12-16 (§6).
- [ ] The internal review's findings are fixed (`independent-review-2026-12-17.md`): F-1 to F-16, plus F-18's confirmed weakness (the schedule freshness stamp). Three items are left to the owner:
  - **F-8 on chain and F-17 recovery:** both are in the v3 stack, tested (Foundry 292 tests; fork rehearsal v3 24 of 24), **deployed 2026-12-19** and configured (`docs/security/market-stack-v3-manifest.md`). Left for the owner: the recovery key needs about 0.01 USDC for gas before any emergency use. The Gas Station policy needs no change: it has no contract list (manifest §5).
  - **F-18 Circle scope:** the entity secret signs for every wallet in the entity. Decide on `docs/security/circle-credential-isolation.md` (separate seeder and settlement entities, ideally before the v3 deploy), or accept in writing.
- [ ] Migrations 0085 to 0088 are applied: `dispute_window_outcome`, the settlement record guards, `seeder_capital_commitments.scope` and `override_authorizations`. Check: the Vercel build log shows "migrations applied successfully".
- [ ] **Owner override key (F-11).** The owner created the offline keystore and set its public address as `OVERRIDE_OWNER_ADDRESS` in Vercel. One override was proposed, signed and executed end to end on a fork or staging (`settlement-override.md`). Until then, manual overrides are closed.
- [ ] **Combo allocation (F-10).** `SEEDER_COMBO_*` is unset in production, so real combo liquidity is zero. `seeder:capital status` shows the combo allocation as 0.
- [ ] **Halt watchdog cadence.** The cron-job.org job in `halt-watchdog-cron.md` §1 calls `/api/cron/halt-watchdog` every 5 minutes with the cron secret (an owner action; free), and its failure, recovery and auto-disable notices go to the owner. The verification in §4 was done, with its date recorded here. The daily Vercel cron is only a backstop. _Progress 2026-12-19: the job exists (9114152) and its first run answered 200; this box stays open until §4 steps 2 to 4 are done._
- [ ] **Watchdog dead-man's switch.** Migration 0089 (`ops_heartbeats`) is applied, and `/api/ops/alerts` shows no `halt_watchdog_stale`. After `SEEDER_LIVE=1`, a stale watchdog is critical and the alert probe pages.
- [ ] The configured `seederLiquidityRouter` is router v3 (`0x6E77BC024D7e2a8bc0E5E5C489Fa128C07a1C258`). Router v1 (`0xbAB0…710e`) and router v2 (`0xcC4e…05A3`) hold nothing.
- [ ] v3: the recovery key is held offline in two copies (owner); `registry.operator()` is the `OperatorRecovery`; `recovery.primary()` is the seeder; `router.seeder()` equals it; and `/api/ops/alerts` shows none of `operator_recovery_locked`, `operator_recovery_change_pending`, `operator_recovery_seat_moved` or `operator_recovery_unreadable`.

## B. Settlement readiness

- [ ] NFL: `SPORTRADAR_API_KEY` is set in production (it is, as of 2026-12-17) and the last week's NFL finals show both sources agreeing (`resolution_reviews`, policy `dual-source`, state `VERIFIED`).
- [ ] G5 (the NFL fails open to one source) is fixed by review F-5: with a feed down, a two-feed league holds settlement. The owner knows that an outage now waits for a person (the audited override) rather than settling on one feed.
- [ ] Non-NFL leagues are at weight 0 in `SEEDER_PRIORITY` (G1). A non-NFL league is funded only after it has a second source.
- [ ] `RESOLUTION_OPS_KEY` is in the owner's Keychain (`mantua-resolution-ops-key`), and the owner-signed override path (F-11) was tried on a fork or staging.
- [ ] The Circle signer wallet calls only the Resolver. This limit is enforced on the server (D-187): Circle's Gas Station cannot scope a policy to a contract or a wallet, so there is nothing to set in the console. Check in the console only that policy `93ca4d05…` is active and that no Mantua contract or wallet is on its blocked-addresses list.

## C. Capital (owner)

- [ ] The limits in `seeder-config-proposed.md` are set in Vercel production. `SEEDER_LIVE` is NOT set yet.
- [ ] `MARKET_SEED_USDC` in production is confirmed (10,000,000 = 10 USDC a market is assumed).
- [ ] Owner: send 100 USDC to the seeder `0x77cb5d60837fbbcb0d7ea2fcb4c36ffab26781ba`. `status` shows the balance and a snapshot.
- [ ] Owner: set `SEEDER_LIVE=1`, then redeploy. Record the time.

## D. First 24 hours

- [ ] The live-sync result shows `haltWatchdog` as an object, not "disabled (no operator signer)". After the first game ends, its pool is paused on chain (`marketState(poolId).paused` is true) (review F-8).
- [ ] The first pass funds at most 8 markets and 80 USDC. Every commitment is `committed` and every market has `funded_at`.
- [ ] The seeder's balance change equals the sum of the commitments (no `seeder_unexplained_balance_change`).
- [ ] A buy on a funded market works. A buy on an unfunded one returns 503 `MARKET_UNFUNDED`.
- [ ] After the first game ends: the market resolves with both NFL sources agreeing, then the seeder reclaims, and the commitment becomes `reclaimed` with `returnedRaw`.
- [ ] `seeder:capital report 1` matches the explorer.
- [ ] Every finished market's seed is reclaimed within 14 days (the halt watchdog stops watching resolved pools after that, review F-8).

If any box in D fails: `emergency-shutdown.md`, step S1, then investigate.

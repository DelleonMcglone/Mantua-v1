# Production activation checklist: funded markets on Arc

Every box needs evidence: a link, a command output or a signed line. "Owner" means the owner does it or signs it; nothing marked owner is done by an agent.

## A. Before anything is set

- [ ] **Independent security review done.** Scope in `security-review-package.md`. Every finding is closed, or accepted in writing by the owner. (No external audit has been done to date.)
- [ ] PRs #492 (unfunded markets refused) and #493 (audit A-2 to A-5) merged, and their migrations (0084) applied. Check: the Vercel build log shows "migrations applied successfully".
- [ ] `npm run seeder:capital -w @mantua/server -- status` against production prints reserve, limits, live = no, paused = no, and no unverified commitments.
- [ ] On-chain roles match `security-review-package.md` §3. Read them with `cast call`:
  - Resolver signer = the Circle signer;
  - registry operator = the seeder;
  - registry keeper = the keeper.
- [ ] `npm run markets:key-check -w @mantua/server` on production shows the keeper, seeder and signer as three different addresses.
- [ ] The kill-switch drill (incident runbook §13) was run in the last 30 days, and the seeder pause drill was run once (see `emergency-shutdown.md`, step S1).
- [ ] Alerts reach a person: `/api/ops/alerts` is watched and the `seeder_*` alerts are routed (`monitoring-plan.md`).
- [ ] The fork rehearsal (`lifecycle-rehearsal.md`) passes on the main commit being activated. It has 21 checks, including the review's attacks: 3d (F-7) and 6e (F-8).
- [ ] The independent review's high and medium findings F-1 to F-5, F-7 and F-8 are fixed (`independent-review-2026-12-17.md`). F-6 and F-9 to F-18 are fixed, or accepted in writing by the owner.
- [ ] Migration 0085 (`dispute_window_outcome`) is applied. Check: the Vercel build log shows "migrations applied successfully".
- [ ] Router v2 (`0xcC4eaF450b19De4D68c8f88Aae7768598fED05A3`) is the configured `seederLiquidityRouter`, and v1 (`0xbAB0…710e`) holds nothing.

## B. Settlement readiness

- [ ] NFL: `SPORTRADAR_API_KEY` is set in production (it is, as of 2026-12-17) and the last week's NFL finals show both sources agreeing (`resolution_reviews`, policy `dual-source`, state `VERIFIED`).
- [ ] G5 (the NFL fails open to one source) is fixed by review F-5: with a feed down, a two-feed league holds settlement. The owner knows that an outage now waits for a person (the audited override) rather than settling on one feed.
- [ ] Non-NFL leagues are at weight 0 in `SEEDER_PRIORITY` (G1). A non-NFL league is funded only after it has a second source.
- [ ] `RESOLUTION_OPS_KEY` is in the owner's Keychain (`mantua-resolution-ops-key`), and the manual override path was tried on a fork or staging.
- [ ] The Circle signer wallet's Gas Station policy is limited to the Resolver (D-187), checked in the Circle console.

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

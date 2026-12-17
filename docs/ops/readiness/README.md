# Operational readiness report: funded markets on Arc

Prepared 2026-12-17 for the owner. It answers the brief of 2026-12-17: prepare the operational validation phase without activating the seeder, moving funds, changing on-chain permissions or adding paid services. **None of those was done.**

**Verdict:** **Not ready to activate funded markets.** The code, controls and runbooks are in place, and the lifecycle works on a fork. Four blockers remain:

1. **a critical finding from the fork rehearsal: anyone can withdraw the seed liquidity (R-1).** The fix, an owned liquidity router, is built and tested in #496. Deploying it is the owner's decision;
2. ~~two capital-engine measurement bugs (R-2, R-3)~~: fixed in #495; the fork rehearsal now passes 18 of 18;
3. the independent security review;
4. the owner's decision on the NFL fail-open (G5);
5. the owner's funding and activation switch.

Model signals stay off regardless: C-4 is about five seasons away.

## The package

| Document                                                                 | Brief item                                                          |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `security-review-package.md`                                             | 1: the independent security review package (PRs #479, #484 to #491) |
| `lifecycle-rehearsal.md`                                                 | 2: testnet and fork rehearsals of the full lifecycle                |
| `c4-status.md`                                                           | 3: Stage 1 condition C-4                                            |
| `audit-findings-a1-a5.md`                                                | 4: the 16-league audit, A-1 to A-5                                  |
| `dual-source-coverage.md`                                                | 5: dual-provider outcome verification per league                    |
| `league-operations-check.md`                                             | 6: research, agent and paper trading without funded markets         |
| (this report, "Shadow evaluation")                                       | 7: prospective shadow evaluation                                    |
| `activation-checklist.md`, `emergency-shutdown.md`, `monitoring-plan.md` | 8                                                                   |
| `seeder-config-proposed.md`                                              | 9: the initial seeder configuration, prepared and not active        |

## Completed

| Requirement                                   | Evidence                                                                                                                                                                                                                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR #491 (capital engine) merged with CI green | Merged 2026-12-17 00:33Z. gitleaks, typecheck, lint, test, browser e2e, mobile e2e, client build canary and csp e2e all passed.                                                                                                                                             |
| Migration 0083 applied in production          | Vercel build log of the #491 deploy, "migrations applied successfully", 00:34Z                                                                                                                                                                                              |
| Production seeder disabled                    | `vercel env ls production`: no `SEEDER_*`, no `MARKET_SIGNER_PRIVATE_KEY`. With no writer and `live: false`, creation stops before any transaction (`markets-onchain.ts:542-546`). `MarketFactory.marketCount()` = 0.                                                       |
| PR #490                                       | Already merged 2026-12-17 00:03Z (commit 6bd0b79), not open                                                                                                                                                                                                                 |
| Unfunded markets refused everywhere           | PR #492, merged 00:48Z (`league-operations-check.md`)                                                                                                                                                                                                                       |
| Audit A-1 to A-5                              | A-1 done earlier (#476, #477). A-2 to A-5 in PR #493 (D-190): merged 00:56Z with every check green; migration 0084 applied in the production build at 00:57Z.                                                                                                               |
| Lifecycle rehearsals                          | 249 contract tests pass, including the Arc-fork lifecycle. The keeper fork proof passes 6 of 6. The server-path fork rehearsal passed 15 of 18 checks; the 3 failures were bugs R-2 and R-3. Both are fixed in #495, and it now passes 18 of 18 (`lifecycle-rehearsal.md`). |
| Seeder config 20 / 8 / 80 / 80 prepared       | `seeder-config-proposed.md`, checked through the engine's own parser                                                                                                                                                                                                        |
| Every league works without funded markets     | `league-operations-check.md`                                                                                                                                                                                                                                                |
| Shadow evaluation running                     | See below                                                                                                                                                                                                                                                                   |

## Shadow evaluation (item 7)

Read-only: no model was promoted, no holdout touched, no frozen file changed.

- `calibration-live` runs hourly (last success 2026-12-16 23:55Z). `prospective-report`, `shadow-report` and `schedule-elo-report` ran green this week.
- `frozen-versions.test.ts` passes on main: the frozen closure is unchanged since #317.
- The two "new record" versions in the prospective report (`1.0.0+f38c46c57189`, `task-003+0637855a84c5`) were recomputed from #310's commit and match exactly. They are rows from that closed 2026-11-29 incident, not a new drift.
- Per-league shadow models: no league is near 300 paired games, so there is no verdict. Since PR #493 (merged 2026-12-17), leagues are judged by rule v2, and v2 (history-seeded) records beside v1.
- NFL prospective test: about 36 games scored at −24 h against targets of 1,470, 849 and 300. Interim, not evidence.

## Outstanding blockers

| #   | Blocker                                                                                                                                                                                                                                          | Owner of the next step                                                                           | Why it blocks                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| B0  | **R-1: seed liquidity can be withdrawn by anyone.** The fix is built and tested in #496: `SeederLiquidityRouter`, where only the registry operator can touch the seed; fork rehearsal 19 of 19. The server refuses to seed until it is deployed. | Owner: review, then deploy with the deployer key (`docs/security/seeder-liquidity-router.md` §6) | Until it is deployed, no market can be seeded                                                                     |
| B0b | ~~R-2 and R-3: capital engine spend measurement~~                                                                                                                                                                                                | **Fixed in #495**: the fork rehearsal passes 18 of 18                                            | —                                                                                                                 |
| B1  | **Independent security review** of the scope in `security-review-package.md`                                                                                                                                                                     | Owner, to choose and engage a reviewer (a paid service: needs the owner's authorization)         | No external review has been done; real user money would sit in these contracts                                    |
| B1a | **Review findings F-1, F-2 and F-3** (`docs/security/independent-review-2026-12-17.md`):<br>• pool price set before the seed lands (needs a new router);<br>• new markets never marked funded;<br>• voids act on one read.                       | Fix in code; the router redeploy is the owner's step                                             | Seeding would lose value to price manipulation, markets would be unbuyable, and one bad read could cancel payouts |
| B2  | **G5: the NFL fails open to one source** when Sportradar is down                                                                                                                                                                                 | Owner, to decide: fix (a settlement code change) or accept for the pilot                         | The only dual-source league can still settle on one source                                                        |
| B3  | Funding: 100 USDC to the seeder                                                                                                                                                                                                                  | Owner                                                                                            | Needed to use the 80/80 limits with the 20 reserve                                                                |
| B4  | `SEEDER_LIVE=1`                                                                                                                                                                                                                                  | Owner, last, after B1 to B3 and the checklist                                                    | The activation switch                                                                                             |

**Not blockers for an NFL-only pilot, but blockers for other leagues:**

- **G1:** no second outcome source for 16 leagues. Those leagues stay at weight 0.
- **G2:** voids act on a single read.
- **G3:** soccer AET and penalties depend on text.
- **G4:** held games are re-read for 7 days only.

## Security risks, ranked

1. **Seed liquidity open to withdrawal** (R-1). Critical; found on the fork 2026-12-17. No market exists on mainnet, so nothing has been exposed.
2. **Single-source settlement** (G1, G5). A wrong ESPN final settles a market wrongly. Mitigation: NFL-only funding; hold NFL resolutions without Sportradar (proposed); the manual override.
3. **Circle API credentials.** `CIRCLE_API_KEY` and `CIRCLE_ENTITY_SECRET` in Vercel control both the signer and the seeder wallets. A leak of the Vercel environment exposes both. The Gas Station policy limits gas sponsorship to the Resolver, but not what a holder of the API secret could ask Circle to sign. Mitigation:
   - keep the seeder's balance small (80 + 20);
   - rotate the secret if Vercel is ever exposed;
   - consider Circle's transaction policies per wallet (no new service).
4. **The override key.** `RESOLUTION_OPS_KEY` can force a result. It is in the owner's Keychain and Vercel. Who can read Vercel production is the real control.
5. **The keeper's raw key** in Vercel. Bounded: the keeper writes three registry fields only. It can mislead the hook's state (fees, freeze), but cannot move funds.
6. **The capital engine is new** (one day old). The fork rehearsal found two measurement bugs (R-2, R-3), both fixed in #495 with tests; the rehearsal now passes 18 of 18. It has not run with real money. Mitigation: the small limits, daily reports against the explorer, and the S1 pause.
7. **No external audit** of the contracts at all (Phase 10 sign-offs were internal, 2026-10-01).

## What was not done, on purpose

- No funds moved. No wallet funded. No on-chain role changed.
- No production variable set; no `SEEDER_*` in production.
- No paid service added.
- No model promoted; no holdout read; no frozen file edited.
- No settlement safeguard changed: G2 to G5 are proposals only.

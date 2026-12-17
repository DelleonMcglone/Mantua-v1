# Independent security review package — PRs #479, #484 to #491

Prepared 2026-12-17 for an independent reviewer. **No external audit has been done.** Every review listed here was done by the team, so treat it as a map, not as evidence of safety.

The package covers:

- settlement safety;
- the second outcome source;
- the settlement signer;
- the keeper and seeder keys;
- the seeder capital engine.

The reviewer is asked to judge each section's claims against the code and the chain.

## 1. Scope

| PR          | Merged          | What it changed                                                                                                     | Main files                                                                                                             |
| ----------- | --------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| #479        | 2026-12-16      | Track A settlement safety: the override key (`RESOLUTION_OPS_KEY`), the sweep lease, reconciliation, rule snapshots | `server/src/lib/sports/market-settle.ts`, `market-resolution.ts`, `cron-resolution.ts`, `resolution-store.ts`          |
| #484        | 2026-12-16      | A suspended game waits for its final instead of being voided                                                        | `market-settle.ts`, `lib/schedule/espn-schedule.ts`                                                                    |
| #485        | 2026-12-16      | Sportradar NFL cleared in the data-source registry (D-185)                                                          | `docs/data-sources/`, `lib/data-use/`                                                                                  |
| #486        | 2026-12-16      | A6 second source: Sportradar and ESPN check each other's NFL finals (D-186)                                         | `lib/sports/cron-resolution.ts`, `market-resolution.ts`                                                                |
| #487 / #488 | 2026-12-16      | Settlement signed by a Circle developer-controlled wallet (D-187)                                                   | `lib/sports/market-writer.ts`, `lib/sports/resolution-signer*.ts`, `docs/security/key-separation-threat-model.md` §5–6 |
| #489 / #490 | 2026-12-16 / 17 | The keeper and seeder each get their own key (D-188)                                                                | `lib/sports/markets-onchain.ts` (`seederWriter`), `registry-keeper*.ts`, threat model §7                               |
| #491        | 2026-12-17      | The seeder capital engine: check, reserve, limit and record every seeder spend (D-189); production off              | `server/src/lib/seeder-capital/*`, migration 0083, threat model §8                                                     |

Open follow-ups the reviewer should also read:

- **#492:** unfunded markets refused in every buying path (503 `MARKET_UNFUNDED`); the paper and agent fallbacks.
- **#493:** the per-league audit fixes.

## 2. Contracts on Arc Mainnet (5042)

No contract changed in this range: every PR above is server code or docs. Still in scope as what the server drives:

| Contract                            | Address                                      | Source                                    | Earlier internal review                                         |
| ----------------------------------- | -------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------- |
| MarketFactory                       | `0x52e8c370Ff772408b925f8524f49BFd1B96Beb93` | `contracts/src/markets/MarketFactory.sol` | `docs/security/markets-contracts-review.md`                     |
| Resolver                            | `0x448E16702C19fF0b0AF7b51D675Cc40f1b2D5281` | `contracts/src/markets/Resolver.sol`      | same                                                            |
| MarketStateRegistry                 | `0xEA8c2f329E7eBD9a67FA7E502CEcc938bE3ec7a6` | `contracts/src/hooks/dynamic-market/`     | `docs/security/dynamic-market-hook-review.md`                   |
| Dynamic-market hook and PoolManager | `docs/security/hook-deployments.md`          | `contracts/src/hooks/dynamic-market/`     | `dynamic-market-hook-review.md`, `dynamic-market-fee-review.md` |

Static analysis: `contracts/slither.config.json` and `docs/security/slither/`. Test suite: `forge test --root contracts`. 249 tests passed on 2026-12-17, including the Arc-fork lifecycle (`test/integration/MarketLifecycleForkE2E.t.sol`).

## 3. Roles read from the chain, 2026-12-17

| Role               | Address                                      | Holder                                                                                       | Signs with                                                   | Can do                                                                    |
| ------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Resolver operator  | `0x4EF85782DE0826BeaF9B40Cc534C9aAf849312C3` | deployer                                                                                     | owner's keystore, typed by the owner                         | `setSigner`, operator handover                                            |
| Resolver signer    | `0x3a287d9f20EA73b5A4F03cCB08663DD89C030786` | Circle wallet (D-187)                                                                        | Circle API, Gas Station paid, policy limited to the Resolver | freeze, resolve, void                                                     |
| Registry operator  | `0x77Cb5d60837FBbCb0d7Ea2fcb4C36FFaB26781ba` | Circle seeder wallet (D-188)                                                                 | Circle API                                                   | register pools, set keeper, seed and reclaim liquidity                    |
| Registry keeper    | `0xcC42C2E5D269708E8263bf28c9b8Ba4Ae104D6b0` | raw key (`KEEPER_PRIVATE_KEY`, Vercel sensitive; owner copy in Keychain `mantua-keeper-key`) | server                                                       | the three keeper fields only (event state, probability, confidence)       |
| Factory ↔ Resolver | immutable pair                               | —                                                                                            | —                                                            | `resolver.factory()` = factory, `factory.resolver()` = resolver (checked) |

Balances on 2026-12-17:

- seeder: 0 USDC;
- keeper: 1 USDC;
- deployer: 0.364 USDC;
- signer: 0 USDC (gas from Circle Gas Station).

`MarketFactory.marketCount()` is 0, so no market exists on mainnet.

## 4. Threat models to review

- `docs/security/key-separation-threat-model.md`:
  - §1 to §4: today's keys, the threats, the target separation and the order of the steps;
  - §5 to §6: the settlement signer;
  - §7: the keeper and seeder;
  - §8: the capital engine.
- `docs/security/findings.md`, `launch-gate-review.md` and `sign-off.md`: the history and the waivers.
- `docs/ops/incident-runbook.md` §1 (kill switch) and §2 (mis-resolution).

## 5. What the reviewer should try to break

Settlement verification:

1. **Can a final be acted on from one source?**
   - The NFL needs ESPN and Sportradar to agree, but it **fails open** to one source when Sportradar is down, unset, or on a `?dates=` backfill (`cron-resolution.ts:98`, `:110-127`).
   - The 16 other leagues are single-source by policy (`market-resolution.ts:123-127`, `:178`).
   - See `dual-source-coverage.md`.
2. **Voids.** Cancelled, postponed and abandoned games act on a single read, before the stale check (`market-settle.ts:58-61`; `ingest.ts:205-211`).
3. **Extra time.** Soccer AET or penalties is detected from the short status text only (`espn-schedule.ts:114-115`). Such games are held for a person; confirm nothing settles them automatically.
4. **Override key.** `RESOLUTION_OPS_KEY` can force a result. Check who holds it, how it is compared (constant-time), and what is logged.

Signer and keys:

5. Could the Circle signer wallet sign anything other than Resolver calls? The Gas Station policy is limited to the Resolver, but Circle API access itself is not. Who holds `CIRCLE_API_KEY` and `CIRCLE_ENTITY_SECRET`?
6. Could the keeper key, if stolen, move money? Intended answer: no, it writes three registry fields only. Verify in the registry source.

Capital engine:

7. Every seeder spend must be:
   - checked against the on-chain balance;
   - reserved in `seeder_capital_commitments` before any transaction;
   - limited by reserve, daily, exposure and active-market caps.

   Look for:
   - a path that sends from the seeder without a commitment (`markets-onchain.ts` `createMarketsOnChain`, `rebandOpenMarkets`, `reclaimSettledMarkets`);
   - a race between two passes (the lease);
   - a commitment left `pending` after a crash (the `resolve` command).

8. **Unfunded markets.** A market created but not seeded must refuse buys. Covered by #491's `markets.funded_at` and #492's routes.

Liquidity:

9. **Found by the fork rehearsal (R-1, critical):** seed liquidity is added through v4's public `PoolModifyLiquidityTest`, so the router owns the position and any caller can remove it. Review the proposed owned router, and look for any other path where Mantua's capital sits in a position it does not own.

Data:

10. Are rule snapshots (0080), event revisions (0081) and evidence hashes (0082) append-only in practice? And does the sweep lease (0079) really stop two passes overlapping?

## 6. Evidence index

| Claim                         | Evidence                                                                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Seeder disabled in production | `vercel env ls production`: no `SEEDER_*`, no `MARKET_SIGNER_PRIVATE_KEY`. With no writer and no `SEEDER_LIVE`, nothing is seeded. |
| Migration 0083 applied        | Vercel build log of the #491 deploy, "migrations applied successfully", 2026-12-17 00:34Z                                          |
| #491 CI                       | gitleaks, typecheck, lint, test, browser e2e, mobile e2e, client build canary and csp e2e all green                                |
| Keeper on a fork              | `npm run keeper:fork-proof -w @mantua/server`: 6 of 6 steps pass (2026-12-17)                                                      |
| Contract lifecycle on a fork  | `forge test --root contracts --match-path "test/integration/*.t.sol"` passes                                                       |
| Server lifecycle on a fork    | `lifecycle-rehearsal.md`                                                                                                           |
| Roles                         | the `cast call` reads in §3                                                                                                        |

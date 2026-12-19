# Security review package for the external reviewer

Prepared 2026-12-19. The reviewed commit is named in `REVIEW-BASELINE.txt` at the root of the archive this file came in; the checks run against that commit, and the archive's checksum, are in the baseline record sent with it (`security-review-baseline.md`). Chain facts in this file were read from Arc Mainnet at block 37,172,675.

**No external review has been done.** Every review listed here was done by the team or by AI agents working for it. Treat this package as a map of what exists and what the team believes, not as evidence of safety. The reviewer is asked to judge each claim against the code and the chain.

The external review is mandatory before any real capital is used (owner decision, 2026-12-17). Nothing is live: no market exists on mainnet, the seeder holds 0 USDC, and the seeder switch is off.

Contents:

1. [What Mantua is](#1-what-mantua-is)
2. [What the review is for](#2-what-the-review-is-for)
3. [Scope](#3-scope)
4. [Contracts on Arc Mainnet](#4-contracts-on-arc-mainnet-chain-5042)
5. [Roles and keys](#5-roles-and-keys)
6. [Trust assumptions](#6-trust-assumptions)
7. [What we ask the reviewer to try to break](#7-what-we-ask-the-reviewer-to-try-to-break)
8. [Earlier internal findings](#8-earlier-internal-findings)
9. [Known open items and accepted risks](#9-known-open-items-and-accepted-risks)
10. [How to build, test and rehearse](#10-how-to-build-test-and-rehearse)
11. [Rules of engagement](#11-rules-of-engagement)
12. [What we ask for back](#12-what-we-ask-for-back)
13. [Change control during the review](#13-change-control-during-the-review)
14. [Document index](#14-document-index)
15. [For the owner, before sending](#15-for-the-owner-before-sending)

## 1. What Mantua is

Mantua is a sports prediction market on Arc Mainnet (chain 5042), where USDC is the native gas token.

- Each market is a yes/no question about one game. A `Market` contract holds USDC and mints one YES and one NO token for each USDC deposited. After settlement, the winning token redeems for 1 USDC. A voided market redeems both tokens at 0.5 USDC.
- Each outcome token trades against USDC in a Uniswap v4 pool. A hook (`DynamicMarketHook`) sets the fee and halts trading from on-chain state held in `MarketStateRegistry`.
- Mantua itself provides the first liquidity in each pool (the "seed", 10 USDC a market in the first configuration). The seed is the team's capital at risk.
- A server (TypeScript, Express, Postgres) creates markets, seeds them, keeps the registry's state current, and settles markets from sports data feeds.
- Users hold their own wallets (Privy and Circle). The server builds transactions for them; it does not hold user funds.

## 2. What the review is for

The owner will decide whether to fund the seeder with 100 USDC and open two NFL games (four markets) on the strength of this review. The questions, in order of importance:

1. Can anyone other than the seeder take the seed liquidity, or the USDC a `Market` holds?
2. Can a market settle to the wrong outcome, or settle twice, or be reopened after it is final?
3. If one server key or one Circle credential is stolen, what is the worst outcome, and is it what the threat model says?
4. Can the server spend more of the seeder's USDC than the configured limits allow?
5. If the seeder key is lost, can the capital be recovered, and can the recovery path itself be abused?

## 3. Scope

### In scope: contracts (2,129 lines of Solidity)

| File                                                                                                                                      | Lines | Deployed                          |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----- | --------------------------------- |
| `contracts/src/markets/Market.sol`                                                                                                        | 261   | created per market by the factory |
| `contracts/src/markets/MarketFactory.sol`                                                                                                 | 84    | yes                               |
| `contracts/src/markets/Resolver.sol`                                                                                                      | 146   | yes                               |
| `contracts/src/markets/OutcomeToken.sol`                                                                                                  | 38    | created per market                |
| `contracts/src/markets/SeederLiquidityRouter.sol`                                                                                         | 201   | yes (v3)                          |
| `contracts/src/markets/MarketPoolBootstrap.sol`                                                                                           | 80    | library                           |
| `contracts/src/hooks/dynamic-market/DynamicMarketHook.sol`                                                                                | 163   | yes (v3)                          |
| `contracts/src/hooks/dynamic-market/MarketStateRegistry.sol`                                                                              | 168   | yes (v3)                          |
| `contracts/src/hooks/dynamic-market/OperatorRecovery.sol`                                                                                 | 199   | yes (v3)                          |
| `MarketFeeCalculator`, `MarketFeeFormula`, `MarketFlow`, `MarketMath`, `RiskPolicy`, `MarketErrors`, `IMarketStateRegistry` (same folder) | 789   | libraries and interface           |

Deploy script: `contracts/script/DeployMarketStackV3.s.sol`. Compiler settings: `contracts/foundry.toml` (optimizer on, 200 runs, `via_ir`). The v3 contracts were built with solc 0.8.35.

Not written by Mantua, and in scope only as used: Uniswap v4 `PoolManager` at `0xee196B3F83Fe6f57E074C399DBdeFe07e1407636` and Arc's native USDC at `0x3600000000000000000000000000000000000000`.

### In scope: server paths that move money or settle markets

| Area                       | Files                                                                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Creating and seeding       | `server/src/lib/sports/markets-onchain.ts`, `seeder-call-policy.ts`, `market-writer.ts`                                                                         |
| Seeder capital limits      | `server/src/lib/seeder-capital/` (`engine.ts`, `policy.ts`, `store.ts`, `live.ts`, `alerts.ts`)                                                                 |
| Automatic settlement       | `server/src/routes/cron-resolution.ts`, `server/src/lib/sports/resolution*.ts`, `ingest.ts`, `server/src/lib/schedule/market-settle.ts`, `market-resolution.ts` |
| Settlement signer (Circle) | `server/src/lib/sports/circle-resolution-signer.ts`, `server/src/lib/circle/client.ts`, `execute.ts`, `allowed-targets.ts`                                      |
| Manual override            | `server/src/routes/resolution-ops.ts`, `server/src/lib/sports/override-authorization.ts`, `server/src/middleware/resolution-ops-auth.ts`                        |
| Keeper                     | `server/src/lib/sports/registry-keeper.ts`, `registry-keeper-plan.ts`                                                                                           |
| Halt watchdog and alerts   | `server/src/lib/sports/halt-watchdog.ts`, `server/src/routes/cron-halt-watchdog.ts`, the `/api/ops/alerts` route                                                |
| Job lease                  | `server/src/lib/job-lease.ts`                                                                                                                                   |
| Secrets and configuration  | `server/src/env.ts`                                                                                                                                             |

### Out of scope unless the reviewer finds a link to the above

- The forecasting models, research agents and chat assistant.
- Paper trading (no real funds).
- The web client's presentation code.
- Retired contracts: the first hook and registry, and routers v1 and v2 (listed in §4 for completeness; none holds funds).

If something out of scope looks like it can reach in-scope funds or settlement, it is in scope.

### What the archive contains and leaves out

The reviewer receives an archive of one commit, not access to the repository. It is built by `scripts/security/review-archive.sh` from tracked files only.

- **Kept whole:** all server, client and contract source, every test, the migrations (`server/drizzle/`), the lockfile, the CI workflows, the configuration templates (`server/.env.example`, `client/.env.example`) and the security and operations documents. The server typechecks with 0 errors inside the archive.
- **Left out:** forecasting research output (benchmarks, scorecards, experiment results), internal planning and the decision log, marketing media, and test fixtures holding third-party sports and odds data (Sportradar, The Odds API, ESPN, nflverse). The reasons are in `scripts/security/review-archive.exclude`, and every excluded file is listed in `EXCLUDED.txt` at the archive root. `MANIFEST.txt` lists every included file with its git blob id.
- **Effect on tests:** 13 server test files fail inside the archive because the file they read was left out. All are outside the review's scope: `src/lib/assistant/eval.test.ts`, `src/lib/experiments/registry.test.ts`, four files in `src/lib/model-eval/`, four in `src/lib/odds/`, two in `src/lib/research/` and `src/lib/season/nfl-tiebreak.test.ts`. Every other test file passes.
- Proprietary forecasting code stays in the archive because the server does not build without it. It is not in scope.

If the reviewer needs an excluded file, the owner can send it.

## 4. Contracts on Arc Mainnet (chain 5042)

RPC: `https://rpc.mainnet.arc.io`. Explorer: Arcscan.

| Contract                   | Address                                      | Runtime size | Runtime code hash (keccak256) |
| -------------------------- | -------------------------------------------- | ------------ | ----------------------------- |
| MarketStateRegistry (v3)   | `0x902F0325C6CCdB0B70A9EB956081bBec7a17f276` | 2,545 bytes  | `0xa819e90b…4575135c`         |
| OperatorRecovery           | `0xeA7140cBEEd3eeF6e46964f74a855f879d97de21` | 3,440 bytes  | `0x0cb799b2…28326489`         |
| DynamicMarketHook (v3)     | `0xC5C3ac62e02a421de102C1d67a00BeA1c5cB68c0` | 7,873 bytes  | `0x9d33beb3…9d155579`         |
| SeederLiquidityRouter (v3) | `0x6E77BC024D7e2a8bc0E5E5C489Fa128C07a1C258` | 5,186 bytes  | `0xb5b386bb…94af7f5b`         |
| Resolver                   | `0x448E16702C19fF0b0AF7b51D675Cc40f1b2D5281` | 1,831 bytes  | `0xc540e8ef…dc42bea7`         |
| MarketFactory              | `0x52e8c370Ff772408b925f8524f49BFd1B96Beb93` | 11,644 bytes | `0xc5146d3d…2b6b6b2a`         |

Full hashes, so the reviewer can confirm the code has not changed (`cast keccak $(cast code <address>)`):

```text
registry  0xa819e90b765d455372021d619f6d95e329a3d7e8579c99774804298f4575135c
recovery  0x0cb799b2b166311ce8e0fa5b7effe3a8e9d14eff3bb1fe9b6be94bdf28326489
hook      0x9d33beb3f50f6176ba62954a3d7d171fd757716d0ce56f7a681a318e9d155579
router    0xb5b386bb949de0fdbff01af1ffcff9c638c3e2ac03bd73a033c2155294af7f5b
resolver  0xc540e8ef56e86754ea6ce58d1c3a8ce0e205bb75fd2a4e204f015dffdc42bea7
factory   0xc5146d3d98d2686f66a86865bb679e72f0454dd13234bc24cc84e11a2b6b6b2a
```

Source verification: the four v3 contracts are on Sourcify (chain 5042) with `match` for creation and runtime bytecode. Arcscan shows this as "verified (partial match)", which means the bytecode matches and only the metadata hash differs. Deployment record: `docs/security/market-stack-v3-manifest.md`.

### Source in this archive against the deployed code

`scripts/security/review-bytecode-check.py` builds the contracts and compares each one with the code on chain, with the constructor-set immutable values and the compiler's metadata hashes blanked in both. Result for all six: **the executable code is identical.** Only the metadata hashes differ (one per contract, three in the factory, which also embeds `Market` and `OutcomeToken`). A metadata hash covers the source files' text and paths, so it changes with a comment or a build folder; it does not change what the contract does. The reviewer can rerun the script (§10).

No contract source file has changed since the v3 deployment on 2026-12-19: the last change under `contracts/src/` is commit `2e1c8d02` (2026-12-18).

The server is different: it is deployed continuously. Production (Vercel) runs the head of `main`, which may be ahead of the reviewed commit. Production does not publish the commit it runs, so the reviewer cannot confirm this independently; the owner can read it in the Vercel dashboard. Production also differs from a local run by configuration, not code: real credentials, `SEEDER_LIVE` unset (seeder off), and `OVERRIDE_OWNER_ADDRESS` unset (overrides closed).

`MarketFactory.marketCount()` is 0. No market exists on mainnet, and no pool has been seeded through router v3.

Retired, holding no funds: router v1 `0xbAB0dd0A59206Bb66D4Eb0dE11506a61817D710e`, router v2 `0xcC4eaF450b19De4D68c8f88Aae7768598fED05A3`, registry v1 `0xEA8c2f329E7eBD9a67FA7E502CEcc938bE3ec7a6`. A log scan from router v1's deployment block (36,754,450) to block 37,111,590 found no logs from either retired router. History: `docs/security/hook-deployments.md`, `seeder-liquidity-router.md`.

## 5. Roles and keys

Read from the chain at block 37,172,675. Only public addresses appear here. No private key, password or API secret is in this repository or this package, and the reviewer should not be sent one.

| Role                          | Address                                         | Held by                                                                            | Can do                                                                       |
| ----------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Registry operator             | `0xeA71…de21` (the `OperatorRecovery` contract) | a contract, not a key                                                              | forwards operator calls from its primary; holds the recovery rules           |
| Recovery primary (the seeder) | `0x77Cb5d60837FBbCb0d7Ea2fcb4C36FFaB26781ba`    | a Circle developer-controlled smart-contract wallet, signed through the Circle API | register pools, seed and reclaim liquidity through router v3, set the keeper |
| Recovery key                  | `0xCEe2aC5a89C450D81756e0b8232233475c6b5a26`    | the owner, offline keystore                                                        | start a 72-hour replacement of the primary; lock the recovery contract       |
| Registry keeper               | `0xcC42C2E5D269708E8263bf28c9b8Ba4Ae104D6b0`    | a raw key held by the server                                                       | write three fields per pool: event state, probability, confidence            |
| Resolver signer               | `0x3a287d9f20EA73b5A4F03cCB08663DD89C030786`    | a Circle developer-controlled wallet                                               | freeze, resolve and void markets                                             |
| Resolver operator             | `0x4EF85782DE0826BeaF9B40Cc534C9aAf849312C3`    | the owner's deployer keystore                                                      | `setSigner`, hand over the operator seat                                     |
| Override owner                | not created yet                                 | the owner, a separate offline keystore                                             | approve one manual settlement by signature; holds no on-chain role           |

Other reads: `registry.pendingOperator()` is zero; `recovery.delay()` is 259,200 seconds; `recovery.locked()` is false; `resolver.factory()` and `factory.resolver()` point at each other.

Balances (native USDC): seeder 0; keeper 1; deployer 0.1212; signer 0 (gas is sponsored by Circle Gas Station); recovery key 0; router v3 0.

Server-held secrets, by name only: `KEEPER_PRIVATE_KEY`, `CIRCLE_API_KEY`, `CIRCLE_ENTITY_SECRET`, `RESOLUTION_OPS_KEY`, `CRON_SECRET`, and optional per-role Circle pairs (`CIRCLE_SEEDER_*`, `CIRCLE_RESOLUTION_*`). They are Vercel "sensitive" variables. `OVERRIDE_OWNER_ADDRESS` (public) is not set yet, so the manual override path is closed.

## 6. Trust assumptions

The team believes the design depends on these. The reviewer is asked to say where an assumption is wrong or stronger than stated.

1. **Circle is trusted for two wallets.** The seeder and the settlement signer are Circle developer-controlled wallets. Whoever holds the API key and entity secret can sign for every wallet in that Circle entity. Circle itself could sign, refuse to sign, or block USDC.
2. **Sports data providers are trusted in pairs for the NFL** (Sportradar and ESPN must agree) **and singly for other leagues.** Other leagues are not to be funded until they have a second source.
3. **The owner is one person.** The deployer keystore, the recovery key and the override key are all the owner's. There is no multi-signature wallet.
4. **The server is trusted to be the only caller with the seeder credential**, and its limits (the capital engine, the seeder call policy) are enforced in server code, not on chain. Circle's Gas Station policy cannot be limited to a contract or a wallet.
5. **Uniswap v4's `PoolManager` on Arc behaves as upstream v4.**
6. **Vercel, Neon (Postgres) and cron-job.org are trusted for availability.** A missed cron run delays settlement and the halt watchdog; it should not cause a wrong settlement.
7. **The keeper key is assumed stealable.** The design intends that a stolen keeper key can degrade fees and halt or delay trading, but cannot move funds or reopen a final market.

Threat model in full: `docs/security/key-separation-threat-model.md`.

## 7. What we ask the reviewer to try to break

### Contracts

1. **Seed ownership (earlier finding R-1, critical).** The first design added liquidity through a public test router, so anyone could remove it. Router v3 is meant to accept calls only from the recovery contract's current primary. Try to add, remove or redirect liquidity as any other address, including through reentrancy from the hook, a token callback, or v4's unlock callback.
2. **Pool initialization (F-1).** Anyone could once set a new pool's price before the seed landed. Check that initialization and seeding now happen in one call with price bounds, and that a pool initialized by a stranger at a bad price is refused or corrected.
3. **One-way finality (F-8).** In registry v3, a pool that reaches FINAL, RESOLVED or VOID must never return to a tradeable state. Try every transition with the keeper key and with the operator.
4. **Operator recovery (F-17).** `OperatorRecovery` holds the registry's operator seat. Check:
   - a stolen recovery key: what can it do at once, and what only after 72 hours;
   - a stolen primary: what it can do until the recovery key locks the contract;
   - whether a replacement can be cancelled, front-run or left half done;
   - whether the seat can be moved out of the contract, and whether router v3 follows the new primary.
5. **Market accounting.** `Market.sol` must always hold 1 USDC for each YES/NO pair, pay the winner 1 USDC, and pay 0.5 each on a void. Look for rounding, double redemption, redemption in the wrong state, and tokens minted without USDC. Invariant tests are in `contracts/test/markets/MarketInvariant.t.sol`.
6. **Resolver.** Only the signer or operator may freeze, resolve or void. A market must not be resolved twice or resolved after a void. Note that anyone may call `Market.freeze()` after the event's maximum duration; check that this cannot be used to harm a live market.
7. **Factory.** `createMarketIfAbsent` is callable by anyone. Check that a stranger creating a market first, with a chosen start time or label, cannot harm the real one (identifier squatting).
8. **The hook's fee and halt logic.** Fees come from registry state. Check for a state in which the fee is zero or above the cap, a swap is allowed while halted, or a stale or malicious keeper write lets someone trade against the seed at a known outcome.

### Server

9. **Settlement to the wrong outcome.**
   - The NFL needs two sources to agree. Find any path that acts on one (earlier findings F-3, F-5).
   - Voids, postponements and suspended games.
   - Soccer results after extra time or penalties: the market is on 90 minutes (F-6).
   - The dispute window: a winner that flips after the window opened (F-4).
10. **The manual override (F-11).** It needs the ops key, the owner's signature over the exact request, a review delay (10 minutes minimum, 30 by default) and a single use. Try: replay, a changed outcome or action, a signature for another chain or market, an edited stored row, an owner address that equals a server key, and a race between two execute calls. The override rehearsal in §10 shows the intended behaviour.
11. **The seeder's spending limits.** Every seeder transaction should be checked against the on-chain balance, reserved in `seeder_capital_commitments` before it is sent, and held under the reserve, daily, exposure and active-market limits. Look for a path that sends without a commitment, a race between two passes, and a commitment stuck after a crash (F-9).
12. **What the seeder credential can call.** `seeder-call-policy.ts` limits targets and functions. Look for a way to reach `USDC.transfer`, an approval to an arbitrary address, or any contract not on the list (F-15).
13. **Circle credentials (F-18).** One entity secret signs for every wallet in a Circle entity. Per-role credentials exist in code (`getCircleClient(role)`), but production still uses one shared pair. Judge the risk as deployed and as planned (`docs/security/circle-credential-isolation.md`).
14. **Combos (F-10).** Signed-in users can create combination markets. Confirm they cannot consume the seeder's limits or capital.
15. **Unfunded markets.** A market that was created but not seeded must refuse buys (`MARKET_UNFUNDED`). Third-party liquidity must not count as funded (F-7).
16. **The halt watchdog and its dead-man switch.** If the watchdog stops running, an alert should fire. Check whether an attacker who can stop the cron job, or exhaust a quota, can hide a halt that should have happened.
17. **Authentication on operator routes.** `/api/cron/*` and `/api/ops/*` take bearer secrets. Check constant-time comparison, that the ops key and the cron secret cannot be the same value, and that no operator route is reachable without one.
18. **Append-only records (F-16).** Settlement evidence, rule snapshots and event revisions are meant to be append-only. Check what the application's database role can still alter.

## 8. Earlier internal findings

Three internal rounds were run on 2026-12-16 and 2026-12-17. Full text and the fix for each: `docs/security/independent-review-2026-12-17.md`.

| Id    | Severity       | Finding (short)                                       | Team's status                                 |
| ----- | -------------- | ----------------------------------------------------- | --------------------------------------------- |
| R-1   | Critical       | seed liquidity sat in a public test router            | fixed: owned router (v3 deployed)             |
| F-1   | High           | anyone could set a new pool's price before the seed   | fixed in the router                           |
| F-2   | High           | new markets never marked funded                       | fixed                                         |
| F-3   | High           | voids acted on one read, skipping safeguards          | fixed                                         |
| F-4   | Medium         | dispute window tied to the event, not the winner      | fixed                                         |
| F-5   | Medium         | two-source rule could drop to one                     | fixed                                         |
| F-6   | Medium         | soccer extra time could settle a 90-minute market     | fixed                                         |
| F-7   | Medium         | third-party liquidity counted as funded               | fixed                                         |
| F-8   | Medium         | stolen keeper key could reopen trading after FINAL    | fixed on chain in registry v3                 |
| F-9   | Medium         | a crashed pass could block the seeder                 | fixed                                         |
| F-10  | Medium         | combos could use up the seeder's capacity             | fixed by owner decision (combo budget)        |
| F-11  | Medium         | the ops key alone could settle any market             | fixed: owner signature, delay, single use     |
| F-12  | Low            | reclaim marked done when a withdrawal failed          | fixed                                         |
| F-13  | Low            | reverted transactions counted as success              | fixed                                         |
| F-14  | Low            | lease released on client disconnect                   | fixed                                         |
| F-15  | Low            | seeder shared the agent's address-only allowlist      | fixed: seeder call policy                     |
| F-16  | Low            | append-only tables could be rewritten by the app role | fixed for the app role; residual in §9        |
| F-17  | Low            | a lost operator key strands every seed position       | fixed: `OperatorRecovery` (v3 deployed)       |
| F-18  | Info           | Circle credential reaches every wallet; smaller notes | code ready, not applied in production; see §9 |
| N1–N6 | Medium to Info | found while re-checking the second round              | fixed (N2 by router v3 following the primary) |

"Fixed" is the team's claim. Each fix is one of the things the reviewer is asked to re-test.

Older reviews, for history: `markets-contracts-review.md`, `dynamic-market-hook-review.md`, `dynamic-market-fee-review.md`, `launch-gate-review.md`, `findings.md`, `sign-off.md` (all in `docs/security/`) and `SECURITY_AUDIT_REPORT.md` at the repository root.

## 9. Known open items and accepted risks

The team already knows these. A reviewer who thinks one is more serious than stated should say so.

1. **Circle credential isolation is decided, not done.** The owner chose separate Circle entities for the seeder and the settlement signer (D-192.2). Until they exist and the roles are moved on chain, one credential signs for both. The seeder move is a 72-hour `ReplacePrimary`.
2. **The override key does not exist yet.** Manual overrides are closed until the owner creates it and sets its address.
3. **Single owner, no multi-signature wallet.** Accepted for a 100 USDC pilot.
4. **Limits are enforced by the server, not on chain.** A stolen seeder credential is bounded by the seeder's balance, not by the configured limits.
5. **The settlement signer's reach.** A stolen settlement credential can resolve or void any frozen market to any outcome. The on-chain Resolver has no delay or second approval.
6. **Leagues other than the NFL have one result source.** They stay at weight 0 (not funded) until a second source exists.
7. **Gas sponsorship.** The Circle Gas Station policy has spend limits and a blocklist only. It cannot be limited to Mantua's contracts.
8. **Watchdog cadence.** The halt watchdog runs every 5 minutes from an external cron service. A halt can be up to that late.
9. **Database append-only protection** is by triggers (migration 0086). The database owner role can still drop a trigger; a separate migration role has not been set up.
10. **The recovery key has no gas.** It needs about 0.01 USDC before any emergency use.
11. **Operational drills not yet run:** the kill-switch drill, the seeder pause drill, and proof that alerts page a person.

12. **Contract libraries are not all pinned in the repository.** `contracts/lib/` is not tracked. `foundry.lock` pins forge-std, OpenZeppelin upgradeable and base-contracts; CI pins OpenZeppelin at `v5.7.0`. Uniswap v4-core, v4-periphery, permit2 and solmate are installed at whatever their default branch holds. The revisions that reproduce the deployed bytecode are listed in §10. A later upstream change could alter a future build without any change in this repository.
13. **One test is flaky in CI.** `server/src/middleware/kill-switch.test.ts` timed out once on 2026-12-19 (240 seconds, a handle left open) and passed on rerun. It tests the kill switch, so the reviewer may want to look at it.
14. **The deployed server commit cannot be confirmed from outside** (§4).

The owner's activation checklist, with the state of each item: `docs/ops/readiness/activation-checklist.md`.

## 10. How to build, test and rehearse

Requirements: Node 20.18 or later, Foundry (`forge`, `cast`), and `arc-anvil` for the fork rehearsals (a build of anvil that emulates Arc's native USDC; `server/src/lib/sports/arc-anvil-bin.ts` shows where it is looked up).

```bash
npm ci
```

Contracts (run from `contracts/`). The libraries are not in the archive. Install them at the revisions that reproduce the deployed bytecode:

| Library                                         | Revision                                           |
| ----------------------------------------------- | -------------------------------------------------- |
| Uniswap/v4-core                                 | `46c6834698c48bc4a463a86d8420f4eb1d7f3b75`         |
| Uniswap/v4-periphery                            | `dce236d4e2057422d0791d9a973a58765eb46f65`         |
| Uniswap/permit2                                 | `cc56ad0f3439c502c246fc5cfcc3db92bb8b7219`         |
| transmissions11/solmate                         | `89365b880c4f3c786bdd453d4b8e8fe410344a69`         |
| OpenZeppelin/openzeppelin-contracts             | `641ba990cad2f7f70878e0d66be1bfbef95710e8` (5.7.0) |
| OpenZeppelin/openzeppelin-contracts-upgradeable | `v5.7.0`                                           |
| foundry-rs/forge-std                            | `v1.16.2`                                          |
| erc-8183/base-contracts                         | `142e669`                                          |

For example `forge install Uniswap/v4-core@46c6834698c48bc4a463a86d8420f4eb1d7f3b75 --no-git`; the full list of commands, without revisions, is in `contracts/README.md`. The exact sources of the four v3 contracts are also on Sourcify.

Then:

```bash
forge test --no-match-path "test/integration/*"
```

```bash
forge test --match-path "test/integration/*.t.sol"
```

The first ran 285 tests in 19 suites with 0 failures on 2026-12-19 (forge 1.7.1). The second forks Arc Mainnet and needs network access. Static analysis: `contracts/slither.config.json`, with the triaged output in `docs/security/slither/`.

Server (run from `server/`; the values are stubs, and no real secret is needed):

```bash
NODE_ENV=test DATABASE_URL=postgres://stub:stub@localhost:5432/stub PRIVY_APP_ID=x PRIVY_APP_SECRET=x npm test
```

Fork rehearsals (from the repository root). Each starts a local fork, impersonates the role holders on that fork, and sends nothing to mainnet:

```bash
npm run lifecycle:fork-rehearsal -w @mantua/server
```

```bash
npm run lifecycle:fork-rehearsal:v3 -w @mantua/server
```

```bash
npm run override:fork-rehearsal -w @mantua/server -- --self-test
```

```bash
npm run keeper:fork-proof -w @mantua/server
```

`keeper:fork-proof` needs the same stub environment variables as `npm test` above; the other three set their own.

Last recorded results: 21 of 21 and 24 of 24 on main `5d8d044b` (`docs/ops/readiness/lifecycle-rehearsal.md` §8), and 9 of 9 for the override rehearsal with a throwaway key (`settlement-override.md` §6). These scripts are a good starting point for an attack: copy one and change a step.

Compare the deployed code with this source (after `forge build` in `contracts/`):

```bash
python3 scripts/security/review-bytecode-check.py
```

Read the chain directly, for example:

```bash
cast call 0x902F0325C6CCdB0B70A9EB956081bBec7a17f276 "operator()(address)" --rpc-url https://rpc.mainnet.arc.io
```

## 11. Rules of engagement

1. **Mainnet fork testing only.** Work on a local fork or a local copy. Send no transaction to Arc Mainnet that touches Mantua's contracts.
2. **No production penetration testing without separate written authorization from the owner.** Production is `mantua.ai` and its API. It serves real users for research and paper trading. Ordinary unauthenticated reading of public pages is fine.
3. **No real capital moves.** Nothing in the review needs real USDC, and the seeder stays unfunded and off throughout.
4. **No production credentials, private keys or keystore passwords.** None is needed. Do not ask for one and do not accept one. If one seems necessary to show a finding, describe the finding instead.
5. **Confidentiality.** The archive is shared only after a confidentiality agreement is signed and a confidential reporting channel is agreed. Findings stay confidential until the owner agrees to publication.
6. **Critical findings are disclosed at once**, privately, on the agreed channel, before the final report. Do not open a public issue.
7. No denial-of-service tests, social engineering or testing of third parties (Circle, Vercel, Neon, the data providers, cron-job.org).

## 12. What we ask for back

A formal report containing:

1. **The reviewed commit and scope**: the commit SHA from `REVIEW-BASELINE.txt`, the contract code hashes covered (§4), and what was not reviewed and why.
2. **An executive summary**, including a plain answer to each of the five questions in §2.
3. **Findings classified by severity** (critical, high, medium, low, informational).
4. **Affected files and functions** for each finding: file and line, or contract and function.
5. **Reproduction evidence**: for anything medium or above, a Foundry test or a change to one of the rehearsal scripts, with the conditions needed and the impact in funds or in wrong settlement.
6. **Recommended remediation** for each finding.
7. **Residual risks and trust assumptions**: where §6 or §9 is wrong or understated, and what remains after the fixes.
8. **Verification of remediation**: a re-test of each fix, naming the commit re-tested.

The owner will close each finding or accept it in writing before any capital is used.

## 13. Change control during the review

From the review baseline until the report and re-test are complete:

- **Frozen:** the contracts and their deploy scripts; settlement (automatic, signer and manual override); the seeder, the router calls and the capital limits; the keeper and halt watchdog; wallet authorization and Circle signing; the server's environment schema; and the dependency manifests and lockfile. The exact paths are in `scripts/security/review-freeze.paths`.
- **Not frozen:** everything else (for example the schedule pages, the chat assistant, research and documents). Production keeps deploying from `main`.
- **Emergency fixes to a frozen path remain permitted.** Each one is disclosed to the reviewer when it is made, with its commit, and is included in the reviewer's later verification.
- **How a change is detected:** `scripts/security/review-freeze-check.sh <baseline-commit>` lists every commit and file that touched a frozen path since the baseline, and prints "no change" otherwise. It is run before the owner tells the reviewer the baseline still stands.
- No contract is deployed, no on-chain role is changed and no capital is moved during the review without telling the reviewer. The planned move to separate Circle entities (§9, item 1) changes on-chain roles; if it happens during the review, it is disclosed in the same way.

## 14. Document index

| Subject                                 | Document                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------- |
| Internal review and fix record          | `docs/security/independent-review-2026-12-17.md`                           |
| Threat model for the keys               | `docs/security/key-separation-threat-model.md`                             |
| v3 deployment manifest                  | `docs/security/market-stack-v3-manifest.md`                                |
| One-way finality (F-8)                  | `docs/security/f8-onchain-finality.md`                                     |
| Operator recovery (F-17)                | `docs/security/operator-recovery.md`                                       |
| The seeder router (R-1, F-1)            | `docs/security/seeder-liquidity-router.md`                                 |
| Circle credential isolation (F-18)      | `docs/security/circle-credential-isolation.md`                             |
| Hook addresses and history              | `docs/security/hook-deployments.md`                                        |
| Manual override: design and owner steps | `docs/ops/readiness/settlement-override.md`                                |
| Fork rehearsal results                  | `docs/ops/readiness/lifecycle-rehearsal.md`                                |
| Two-source coverage by league           | `docs/ops/readiness/dual-source-coverage.md`                               |
| Proposed seeder limits                  | `docs/ops/readiness/seeder-config-proposed.md`                             |
| Monitoring and alerts                   | `docs/ops/readiness/monitoring-plan.md`, `halt-watchdog-cron.md`           |
| Emergency shutdown                      | `docs/ops/readiness/emergency-shutdown.md`, `docs/ops/incident-runbook.md` |
| Activation checklist                    | `docs/ops/readiness/activation-checklist.md`                               |
| Archive contents and exclusions         | `scripts/security/review-archive.exclude`, `EXCLUDED.txt`                  |

The owner's decision log (`docs/decisions/`) is not in the archive. The documents above describe the decisions they rely on (numbered D-185 to D-192); the owner can send the text of any one on request.

## 15. For the owner, before sending

Still pending the owner's confirmation: **the reviewer's identity, the start date, the confidentiality agreement and the reporting channel.** The archive is not to be shared until the last two are in place (§11).

1. **Sign the confidentiality agreement** with the reviewer.
2. **Agree the confidential reporting channel** and put it in the message that carries the archive. No contact details are written in this file.
3. **Send three things:** the archive (`mantua-review-<commit>.tar.gz`), its `.sha256` file, and the baseline record (`security-review-baseline.md`). Send the checksum by a different route from the archive if possible, so the reviewer can check the file was not altered on the way.
4. **Send no secrets** (§11).
5. **Production testing** stays off unless the owner authorizes it separately, in writing.
6. **Tell the reviewer of any emergency fix** to a frozen path (§13).
7. Paying for the review, and its dates, are the owner's to agree.

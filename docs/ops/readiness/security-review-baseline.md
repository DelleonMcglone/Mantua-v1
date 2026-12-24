# External security review: baseline record

Recorded 2026-12-19. This file goes to the reviewer with the archive. It says exactly what was sent, what was checked against it, and what is known to be open.

**Status: prepared, not shared.** The reviewer's identity, the start date, the confidentiality agreement and the reporting channel are pending the founder's confirmation. The archive is not to be sent until the reviewer is confirmed, the agreement is signed, the channel is agreed and the founder has explicitly authorized delivery.

No external review has been done. Every check below was run by the team's AI agent on the founder's computer or in the repository's CI.

## 1. The baseline

| Item                      | Value                                                                           |
| ------------------------- | ------------------------------------------------------------------------------- |
| Reviewed commit           | `e215542abefebf281a14728fc134fe86e6ae0e9d` on `main` (2026-12-19T12:17:05Z)     |
| Archive                   | `mantua-review-e215542a.tar.gz`, 5.1 MB                                         |
| SHA-256 of the `.tar.gz`  | `e56169dea9080f0b3ccc0acad4b44bcc8122aa470f6f62c70a090ce1b2adc7d0`              |
| SHA-256 of the tar inside | `837c08834487ce7b96a7d13e6311c61df8fe0defbf02552efc9b61d66babadfe`              |
| Files                     | 3,664 in the commit; 3,122 included; 542 excluded                               |
| Built by                  | `scripts/security/review-archive.sh e215542a…` (the script as fixed in PR #556) |

To check the file received: `shasum -a 256 mantua-review-e215542a.tar.gz` must print the first hash. The second hash is of the uncompressed tar (`gunzip -c … | shasum -a 256`); it depends only on the commit, so it is the one to compare between two builds.

**Built twice.** The archive was built on the founder's computer (macOS, git 2.50.1) and again on a clean GitHub runner (Linux, workflow "Review archive check", run 50487110800). Both gave the same tar hash, `837c0883…`. The `.tar.gz` hashes differ between the two because the two systems' gzip programs differ; the file to send is the local one, whose hash is above.

Three files in the archive root are generated, not from the commit:

- `REVIEW-BASELINE.txt`: the commit and the counts;
- `EXCLUDED.txt`: every excluded file;
- `MANIFEST.txt`: every included file with its git blob id (`git hash-object <file>` prints the same id, so any single file can be checked).

The archive is tracked source only. It was made with `git archive`, so nothing untracked can be in it: no `.env`, no `node_modules`, no keystore, no local file.

## 2. What was left out

542 files, all listed in `EXCLUDED.txt`, by the rules in `scripts/security/review-archive.exclude`:

| Group                                  | Files | What                                                                                                                                                                                                             |
| -------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forecasting research output            | 305   | `docs/benchmarks` (242), `docs/experiments` (17), `docs/strategy` (14), `docs/audits` (10), `docs/scorecards` (9), the assistant's evaluation set, stage reports, shadow-model runbooks, `research/` (3 R files) |
| Internal planning and history          | 218   | `docs/tasks` (158), `docs/promptHistory` (51), the decision log, legal drafts, design notes, the sources list, a product plan                                                                                    |
| Marketing media                        | 6     | `docs/showcase`, `client/public/media`                                                                                                                                                                           |
| Third-party data kept as test fixtures | 13    | Sportradar, The Odds API, ESPN and nflverse-derived files under `server/src/lib/{research,odds,season}/fixtures`                                                                                                 |

Kept whole: all server, client and contract source; every test; all 90 database migrations; `package-lock.json`; the CI workflows; `server/.env.example` and `client/.env.example`; `docs/security` and `docs/ops`.

Kept although not ours alone, because the server does not build without them:

- `server/src/lib/sports/h2h-data.ts`: head-to-head results generated from nflverse data (openly licensed);
- `server/src/lib/weather/us-places-data.ts`: United States place names and coordinates (public data);
- the forecasting source code. The founder decided on 2026-12-19 that it stays, so the reviewer has a working and representative implementation for compilation, integration testing and security-boundary analysis.

**Effect on the test suite.** Inside the archive the server typechecks with 0 errors and 4,105 tests pass. 14 test files fail, each because a file it reads was excluded; none is in the review's scope:

```text
src/lib/assistant/eval.test.ts
src/lib/experiments/registry.test.ts
src/lib/model-eval/{assistant,calculation,hand-check,redteam}-examples.test.ts
src/lib/odds/{rows,store,the-odds-api-parse,the-odds-api}.test.ts
src/lib/research/{checks,findings}.test.ts
src/lib/season/nfl-tiebreak.test.ts
src/lib/season/playoff-uncertainty-study.test.ts
```

The package document inside the archive says 13; the fourteenth (`playoff-uncertainty-study.test.ts`) was added to `main` shortly before the baseline. This record is the correct count.

## 3. Scans of the archive

Run on the extracted archive, not on the repository.

### Secrets and credentials

| Tool                                                                                   | Result                                                                                                      |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `scripts/security/review-archive-scan.mjs` (15 credential rules, sensitive file names) | **0 hits** in 3,125 files. A planted test value was caught, so the scanner works.                           |
| gitleaks 8.30.1, `dir` mode, on the CI rebuild                                         | 11 lines flagged, all by the `generic-api-key` rule. **Each was read: none is a credential** (table below). |
| gitleaks on every commit of every pull request                                         | passing; this is a required check                                                                           |

The 11 gitleaks lines:

| File and line                                                                    | What it is                                                                      |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `server/.env.example:6`                                                          | `PRIVY_APP_SECRET=` with no value (a template)                                  |
| `server/src/security-audit.test.ts:22`, `:23`                                    | strings beginning `synthetic-…-for-tests`, written for the test                 |
| `server/src/routes/usage.test.ts:11`, `waitlist.test.ts:10`                      | `test-cron-secret-0123456789`                                                   |
| `server/src/lib/thesis/external.test.ts:19`, `trade-quality/research.test.ts:13` | a finding id, `F-0123456789abcdef`                                              |
| `server/src/lib/security/secret-scan.test.ts:56`                                 | a fake key in the repository's own secret-scanner test                          |
| `server/src/lib/sports/keeper-fork-harness.ts:21`                                | anvil's published default account #0, public and worthless outside a local fork |
| `server/src/lib/sports/outcome-balances.test.ts:12`                              | a 20-byte token address (public)                                                |
| `server/src/lib/sports/markets-onchain.ts:419`                                   | ordinary code (`const yesToken = …`); no value at all                           |

The gitleaks allowlist was not changed to silence these. The CI job therefore ends red on that step; the reading above is the result.

### Customer and personal information

- The archive has no database export, log or user record. The repository stores none.
- The scanner found 21 email-shaped strings. All are public vendor contact addresses in `docs/venues` (Polymarket), placeholders in tests (`a@b.co`, `someone@example.test`), a deliberately hostile test URL, a browser push-service address, and one placeholder database user in a test. No customer address, phone number or Privy user id.
- The founder's name appears as the GitHub account in repository links and in local build paths inside `docs/security/slither/*.json`. That is the owner's own name, known to the reviewer.

### Restricted third-party data

- The licensed-data fixtures (Sportradar, The Odds API) are excluded (§2).
- The scanner's data pass found one large data file, `docs/security/slither/markets-dynamic-market.json` (636 KB): the static-analysis output for our own contracts.
- `docs/venues` keeps the public fee schedules of Polymarket and Kalshi and notes on their published terms.

## 4. Verification against the baseline commit

A clean checkout of `e215542a`, 2026-12-19.

| Check                                                                                   | Result                                                                                                              |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Contract unit tests (`forge test`, 19 suites)                                           | 285 pass, 0 fail (forge 1.7.1, solc 0.8.35)                                                                         |
| Contract fork tests on Arc Mainnet (`test/integration`)                                 | 7 pass, 0 fail                                                                                                      |
| Server test suite                                                                       | 4,207 pass, 0 fail, 1 skipped                                                                                       |
| Server typecheck                                                                        | 0 errors                                                                                                            |
| CI on the commit (`CI`: typecheck, lint, tests; `Browser E2E`: browser, mobile and CSP) | all succeeded                                                                                                       |
| Fork rehearsal, deployed stack (`lifecycle:fork-rehearsal`)                             | 21 of 21                                                                                                            |
| Fork rehearsal, v3 stack (`lifecycle:fork-rehearsal:v3`)                                | 24 of 24 on two runs; **one failure in a third run**; partially resolved, open (§6, item 1)                         |
| Override rehearsal (`override:fork-rehearsal -- --self-test`)                           | 9 of 9, fork block 37,179,572 (a throwaway key; the founder's own run is still to do)                               |
| Keeper fork proof (`keeper:fork-proof`)                                                 | 6 of 6                                                                                                              |
| Slither 0.11.6 in CI on this exact commit (workflow `Contracts`, run 50488441960)       | 46 contracts, 102 detectors, 0 results outside the triage file, which holds 63 triaged earlier results (§6, item 5) |
| Frozen-model check                                                                      | 3 pass                                                                                                              |
| Deployed code against this source (§5)                                                  | identical executable code, all six contracts                                                                        |
| On-chain roles and permissions (§5)                                                     | as documented                                                                                                       |
| Freeze check (`review-freeze-check.sh e215542a`)                                        | the baseline itself; no change                                                                                      |

Not run here:

- **Client typecheck, locally.** CI ran it and passed.
- **The 20/8/80/80 limit simulation and production reads** (`seeder:capital status`, `markets:key-check`): they need production secrets, which the agent may not read.

## 5. The source against what is deployed

### Contracts

`scripts/security/review-bytecode-check.py`, on a clean build of the baseline, at Arc Mainnet block 37,179,356:

| Contract              | Address                                      | Deployed code hash (keccak256) | Against this build                  |
| --------------------- | -------------------------------------------- | ------------------------------ | ----------------------------------- |
| MarketStateRegistry   | `0x902F0325C6CCdB0B70A9EB956081bBec7a17f276` | `0xa819e90b…4575135c`          | same code; 1 metadata hash differs  |
| OperatorRecovery      | `0xeA7140cBEEd3eeF6e46964f74a855f879d97de21` | `0x0cb799b2…28326489`          | same code; 1 metadata hash differs  |
| DynamicMarketHook     | `0xC5C3ac62e02a421de102C1d67a00BeA1c5cB68c0` | `0x9d33beb3…9d155579`          | same code; 1 metadata hash differs  |
| SeederLiquidityRouter | `0x6E77BC024D7e2a8bc0E5E5C489Fa128C07a1C258` | `0xb5b386bb…94af7f5b`          | same code; 1 metadata hash differs  |
| Resolver              | `0x448E16702C19fF0b0AF7b51D675Cc40f1b2D5281` | `0xc540e8ef…dc42bea7`          | same code; 1 metadata hash differs  |
| MarketFactory         | `0x52e8c370Ff772408b925f8524f49BFd1B96Beb93` | `0xc5146d3d…2b6b6b2a`          | same code; 3 metadata hashes differ |

The full hashes are in the package, §4, and are unchanged since they were first read.

"Same code" means every byte of the deployed runtime code equals the build, once the constructor-set immutable values and the compiler's metadata hashes are blanked in both. A metadata hash covers the text and paths of the source files, so a comment or a build folder changes it; it is not executed. The factory has three because it carries the code of `Market` and `OutcomeToken`, which it creates.

So: **the contracts the reviewer reads are the contracts that are deployed.** No contract source file has changed since the v3 deployment (last change under `contracts/src/`: `2e1c8d02`, 2026-12-18).

The build used these library revisions, which are not all pinned in the repository (§6, item 2): v4-core `46c6834`, v4-periphery `dce236d`, permit2 `cc56ad0`, solmate `89365b8`, OpenZeppelin `641ba99` (5.7.0). Full ids are in the package, §10.

### On-chain roles, read at block 37,179,359

| Read                                        | Value                                                              |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `registry.operator()`                       | `0xeA71…de21` (the OperatorRecovery contract)                      |
| `registry.keeper()`                         | `0xcC42…D6b0`                                                      |
| `registry.pendingOperator()`                | zero                                                               |
| `recovery.primary()`                        | `0x77Cb…81ba` (the seeder wallet)                                  |
| `recovery.recovery()`                       | `0xCEe2…5a26` (the founder's offline key)                          |
| `recovery.delay()` / `locked()`             | 259,200 seconds / false                                            |
| `recovery.registry()`, `hook.registry()`    | the v3 registry                                                    |
| `hook.poolManager()`                        | `0xee19…7636`                                                      |
| `router.seeder()`                           | `0x77Cb…81ba` (follows the recovery contract's primary)            |
| `resolver.operator()` / `signer()`          | `0x4EF8…12C3` (founder's deployer) / `0x3a28…0786` (Circle wallet) |
| `resolver.factory()` ↔ `factory.resolver()` | each points at the other                                           |
| `factory.marketCount()`                     | 0                                                                  |

Balances (native USDC): seeder 0; keeper 1; deployer 0.1212; signer 0; recovery key 0; router v3 0. The keeper, deployer, signer and recovery key are plain keys (no code). The seeder is a smart-contract wallet (209 bytes of code).

### Server

- GitHub's deployment record shows production (Vercel) deployed from the baseline commit `e215542a` at 2026-12-19T12:19:28Z. Production deploys every merge to `main`, so it will move ahead of the baseline as unrelated work lands. Production does not publish the commit it runs.
- Production differs from the reviewed source by configuration only: real credentials; `SEEDER_LIVE` unset (the seeder is off); no `SEEDER_*` limits set; `OVERRIDE_OWNER_ADDRESS` unset (manual overrides closed); one shared Circle credential for the seeder and the settlement signer (the per-role support in the code is not in use yet).
- The kill switch reads false (`/api/health`).

## 6. Items the reviewer is asked to verify independently

The founder asks the reviewer to check these six for themselves and not to rely on the team's reading. None is presented as resolved; item 1 is partially resolved and stays open.

### 1. The intermittent sell failure in the v3 fork rehearsal: partially resolved, pending independent verification

**Status (founder, 2026-12-19): partially resolved, pending independent security verification.** A cause was reproduced on forks and the test harness was corrected. The finding stays open: the original run was never traced, Circle's gas margin has not been measured on a swap, and the gasless path is untested. The archive and the baseline commit are unchanged; the investigation (PR #565) is supplemental evidence, sent alongside them.

- **What happened.** `npm run lifecycle:fork-rehearsal:v3` was run three times on the baseline. In the first run, step 5b (a trader sells half of a YES position back to the pool through the server's `buildMarketSwap`) ended with `trader tx reverted: 0xaa16a2a5…bacc5`. The buy before it (5a) succeeded, and every other check in that run passed (22 of 23 reported). The second and third runs passed 24 of 24.
- **Investigated 2026-12-19, on forks only.** The same symptom was reproduced on demand, six times out of six (three with the fault, three controls):
  - The rehearsal's trader sent each transaction with the node's bare gas estimate as its gas limit. A bare estimate is the least gas that works at the block time the estimate was made.
  - The hook does slightly more work when at least one second has passed since the pool's last swap. `MarketMath.decayFlow` returns early when no time has passed and otherwise runs a `mulDiv` for each side that has recorded flow, in both `beforeSwap` and `afterSwap`. Measured on the fork: 184,529 gas with no time passed, 185,425 one second later.
  - So a sell estimated in the same second as the buy before it, and mined one second later, runs out of gas. Measured: estimate 198,810; the transaction reverted after 193,258 gas, and the trace shows "out of gas" in the innermost call (the USDC transfer that pays the trader), where the 63/64 rule leaves the least gas. The same transaction with 1,000,000 gas succeeded and used 185,425.
  - With the estimate made and the transaction mined in the same second, it succeeded every time. Whether the original run failed therefore depended on whether a second boundary fell between the estimate and the block, which matches a failure in one run of three.
- **What is still not known.** The original failed transaction was never traced, because its fork was discarded. The reproduction matches its symptom and position exactly, but that the original had this cause is an inference, not an observation.
- **What it is not.** It was not the swap deadline (the first guess): the deadline is ten minutes and the hook's `SwapExpired` was never raised. No contract reverted by its own logic.
- **Exposure for real users, as far as checked.**
  - The app's wallet path does not use a bare estimate. `client/src/lib/privy/wallet-client.ts` adds 25% to the estimate. Measured on the fork with that headroom: a sell mined 1, 2, 30, 300 and 590 seconds after its estimate succeeded each time, using about 185,400 of about 248,500 gas.
  - **Server-signed trades through Circle** (`server/src/lib/circle/execute.ts`; the Sports Agent's trades and the seeder). These wallets are smart-contract accounts, so each trade is an ERC-4337 operation and Circle sets its gas limits; the server sends a fee level only. Circle's documentation does not state the margin it adds. One real operation was measured: the seeder's `acceptOperator` on Arc Mainnet (tx `0xc032d82c…6917e2`, block 36,741,465), replayed on a fork and traced. Circle gave the inner call a limit of 40,383 gas and it used 26,020, so about 55% above use. A margin of that size covers the 900 gas at issue. This is **one sample, of a small call, not a swap**; whether Circle's margin is proportional or fixed is not known. If such a trade did run out of gas, the operation fails, the server records it as failed (`CircleTransactionFailedError`), and the Gas Station policy pays for the attempt, not the user.
  - **The gasless path** (`client/src/lib/gasless`, Privy smart wallets). **Off in production:** `VITE_GASLESS_ENABLED` is not set there (checked by variable name, 2026-12-19) and the code defaults to off. When on, the path drops the app's own gas fields and leaves the limits to the bundler configured in the Privy dashboard, so the app's 25% does not apply. **Untested.** Before it is switched on, a sell landing one second after its estimate has to be tried through that bundler.
  - **Not measured:** gaps longer than 590 seconds, and the case where the market's data turns stale between estimate and block (`RiskPolicy.STALE_AFTER`, 900 seconds).
- **Changed after the baseline** (not in the archive; `server/src/scripts/lifecycle-fork-rehearsal.ts` is not a frozen path): the rehearsal's trader now uses the app's 25% headroom, and a new check, 5d, sets block times by hand and asserts both halves: the bare estimate fails one second later, and the headroom succeeds. With it the deployed-stack rehearsal reports 22 of 22 and the v3 rehearsal 25 of 25 (two runs).
- **Conditions set by the founder.**
  - The Circle gas finding stays open until representative swap operations have been evaluated.
  - `VITE_GASLESS_ENABLED` stays off in production. Before any future gasless activation, the bundler's gas estimation must be tested, including a trade that lands later than its estimate.
  - No mainnet transaction is to be sent solely for testing.
  - No further implementation is authorized at this stage, and no frozen path changes without formal change control (§8).
- **Asked of the reviewer.**
  - Confirm the mechanism independently.
  - Assess gas estimation across representative buy and sell operations, different pool states (first swap, one-sided flow, flow past its maximum age, stale and fresh market data, in play) and changes in block timestamp between estimate and inclusion. Say whether the hook's gas use can vary by more than the app's 25% covers.
  - Assess Circle's margin on swap-sized operations.
  - Verify what happens after a failed transaction on each sending path: how the failure is handled and shown, whether balances and the server's records reconcile with the chain, how retries behave, and whether anything can be executed twice. The team has not verified these for this failure. Starting points: `server/src/lib/circle/execute.ts` (idempotency key, `CircleTransactionFailedError`, receipt timeout), `server/src/lib/circle/finalize.ts`, `server/src/lib/sports/market-agent-trade.ts`, `server/src/lib/combos/combo-agent-trade.ts`, and `client/src/features/markets/wallet-execution.ts`.
- **Where to look.** `contracts/src/hooks/dynamic-market/MarketMath.sol` (`decayFlow`), `MarketFlow.sol` (`decayed`, `record`), `DynamicMarketHook.sol`, `client/src/lib/privy/wallet-client.ts`, and step 5 of `server/src/scripts/lifecycle-fork-rehearsal.ts`.

### 2. Contract dependency revisions are not pinned

- **Fact.** `contracts/lib/` is not tracked. `contracts/foundry.lock` pins only forge-std (v1.16.2), OpenZeppelin upgradeable (v5.7.0) and base-contracts. CI pins OpenZeppelin at v5.7.0. Uniswap **v4-core, v4-periphery, permit2 and solmate are installed with no revision**, so each build takes whatever their default branches hold that day.
- **Evidence from this baseline.** The local build used v4-core `46c6834`, v4-periphery `dce236d`, permit2 `cc56ad0`, solmate `89365b8` and OpenZeppelin `641ba99`, and reproduces the deployed bytecode (§5). The CI run on the same commit installed forge-std **v1.18.0**, not the locked v1.16.2, and v4-core and v4-periphery with "tag: None". So two builds of the same commit can use different library code today.
- **Risk.** A change upstream, or a compromised upstream branch, could alter a future deployment's bytecode with no change in this repository. The contracts already deployed are not affected.
- **Asked of the reviewer.** Confirm that the revisions above reproduce the deployed bytecode; say whether the deployed code depends on any library code that has since changed; and recommend how to pin. The team's intent is to pin every library by commit in `foundry.lock` and in CI. That is a change to a frozen path, so it waits for the review.

### 3. The 11 gitleaks findings the team classified as false positives

The table in §3 gives each file and line and the team's reading. That reading is internal and unreviewed. The reviewer is asked to open each of the 11 lines, confirm that none is or ever was a usable credential, and run their own secret scan of the archive. Two deserve a direct look: `server/src/lib/sports/keeper-fork-harness.ts:21` (stated to be anvil's published account #0) and `server/src/security-audit.test.ts:22-23` (stated to be synthetic). The gitleaks allowlist was not changed.

Limit of what was scanned: the archive has no git history, so the reviewer cannot scan history. The repository's history is scanned by gitleaks in CI on every pull request; a full-history scan result can be supplied on request.

### 4. What the 14 excluded-fixture test files mean for security coverage

- **Fact.** 14 server test files fail inside the archive because a data file they read was excluded (§2). On the full repository at the baseline they all pass (server suite: 4,207 pass, 0 fail).
- **What they test.** The odds feed parser and store (4 files), the research agents (2), the season and playoff simulation (2), the model evaluation examples (4), the assistant's evaluation set (1) and the experiment registry (1).
- **The team's reading.** None of the 67 non-test source files under the frozen, in-scope server paths imports from those six modules directly. This was checked by search; indirect imports were not traced. So the team believes no test of settlement, seeding, the override, the keeper or wallet authorization is among the 14.
- **What this does not show.** Two of the modules take input from outside: the odds feed parser handles third-party responses, and the research agents read third-party pages and carry the prompt-injection tests (`research/checks.test.ts`, `findings.test.ts`). Their tests cannot be run from the archive. If the reviewer considers either a security boundary that can reach in-scope behaviour, the founder can supply the 13 fixture files, subject to the data providers' terms.

### 5. Slither against the pinned commit

- **Run.** Slither 0.11.6, in CI, on commit `e215542a` exactly (workflow `Contracts`, run 50488441960, on the branch `review-baseline-e215542a`, which points at the baseline). Output: "46 contracts with 102 detectors, 0 result(s) found", meaning no result outside the triage file. The same run's contract tests passed (195 in 12 suites, plus the gating fork test).
- **What that rests on.** `contracts/slither.db.json` holds 63 earlier results that the team triaged, each with a reason; Slither hides them. `contracts/slither.config.json` excludes `lib/`, `test/`, `script/` and all dependencies. The full earlier output is in `docs/security/slither/`.
- **Caveats.** The CI run compiled against the libraries it installed that day (item 2), not the revisions listed there. Slither was not run on the founder's computer. A clean result from one tool is not evidence of safety.
- **Asked of the reviewer.** Run Slither, or their own tools, on the baseline with the libraries at the listed revisions, and read the 63 triage reasons instead of accepting them.

### 6. Security-relevant differences between the baseline and later production deployments

- **At the baseline.** GitHub's deployment record shows production deployed from `e215542a` at 2026-12-19T12:19:28Z.
- **Since then.** Production deploys every merge to `main`. As of this record, `main` is ahead of the baseline by documentation and forecasting-research commits only, and `scripts/security/review-freeze-check.sh e215542a…` reports no change to any frozen path. §8 lists every later change that touches a frozen path. The founder will send the reviewer the output of that check, and the commit production runs, at the start of the review and again before the final report.
- **Limits.** The freeze list was written by the team, so a security-relevant file could be missing from it; the reviewer is asked to read `scripts/security/review-freeze.paths` and name any gap. Production does not publish the commit it runs, so this cannot be confirmed from outside. Production's configuration is not in the repository and differs from a local run as described in §5.
- **Transitive dependencies.** `package-lock.json` is frozen, so the resolved version of every npm dependency, direct and transitive, is fixed at the baseline; a lockfile change is treated as a change to a frozen path. The contract libraries are the exception (item 2): they have no lock to freeze, so until they are pinned no contract is to be built for deployment during the review.

## 7. Other known open findings and limitations

The package, §9, lists 14. In addition to the six items above:

1. **A kill-switch test timed out once in CI** (`server/src/middleware/kill-switch.test.ts`, 240 seconds, an open handle) and passed on rerun. Unexplained.
2. **`keeper:fork-proof` needs the stub environment variables** given for `npm test` in the package, §10. Without them it stops at start-up. The package inside the archive does not say so.
3. **The founder's override rehearsal has not been run with the real keystore.** The self-test used a throwaway key.
4. **Circle credential isolation is decided, not done** (package §9, item 1).
5. **GitHub Actions stopped starting jobs twice on 2026-12-19** because of the account's billing state, and recovered. A check that never started shows as failed. This affects evidence, not code.

## 8. Change control

The freeze on security-relevant paths (package §13; the list is `scripts/security/review-freeze.paths`) starts at the baseline commit. It includes `package-lock.json`, so no npm dependency, direct or transitive, can change unnoticed. Emergency fixes stay permitted and are disclosed to the reviewer.

Changes after the baseline, to date:

| Commit                                                                    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Frozen path? |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| PR #556                                                                   | the archive builder adds its generated files through git, so the archive is identical on every machine; adds `MANIFEST.txt`; this record                                                                                                                                                                                                                                                                                                                             | no           |
| the PR that added §6 of this record                                       | the six items for independent verification; Slither on the baseline; no code                                                                                                                                                                                                                                                                                                                                                                                         | no           |
| PR #565 (supplemental evidence)                                           | the rehearsal's trader uses the app's 25% gas headroom; new check 5d; §6 item 1 rewritten with the evidence                                                                                                                                                                                                                                                                                                                                                          | no           |
| `a136ac6bcce23d6cc1aad7a453527e51c5bf6d70` (PR #559), another work stream | `server/src/env.ts`: 4 lines, one optional setting `DB_BACKUP_MONITOR` (a missed-backup alert, off unless set). **Freeze violation, pending formal exception approval.** Kept on `main` by founder decision. Assessed in `security-review-freeze-violations.md`: no unacceptable risk found; residual risks listed there.                                                                                                                                            | **yes**      |
| `108ec28e0738cb1b1fbfc1e03491d84744b76cac` (PR #564), another work stream | `server/package.json`: 1 line, a new script entry `playoff-division:study` for forecasting research. No dependency changed and `package-lock.json` is unchanged. **Freeze violation, pending formal exception approval.** Kept on `main` by founder decision. Assessed in `security-review-freeze-violations.md`: no security effect found.                                                                                                                          | **yes**      |
| PR #586, capability plan item A1 (D-199)                                  | `server/src/env.ts`: four optional settings, `MARKET_INTEL`, `PORTFOLIO_INTEL`, `EXEC_SIM_ROUTING` and `AGENT_INFRA`, each off unless set. Nothing reads them yet. No existing setting's parsing changes. **Exception approved by the founder before the merge** (D-199), limited to these lines.                                                                                                                                                                    | **yes**      |
| SC-4 fix (branch `fix/sc4-refund-original-day`)                           | `server/src/lib/circle/finalize.ts`, `finalize-agent-trade.ts` and one line of test data in `finalize.test.ts`: a failed transaction's reservation is refunded to the day it was made, not to today. The finalization claim and outcomes are unchanged; audit parameters now include the reservation date. **Exception approved by the founder before the merge** (2026-12-23), limited to these three files. See `docs/security/refund-original-day-2026-12-23.md`. | **yes**      |

`scripts/security/review-freeze-check.sh e215542abefebf281a14728fc134fe86e6ae0e9d` prints "no change" while the freeze holds, and the commits and files otherwise. Add a row here for every later change to a frozen path. The check lists the changes marked "yes" above; none is in the archive. The checker and its path list are unchanged and nothing is allowlisted, so it keeps reporting them. Any further change to a frozen path needs the founder's explicit change-control approval before it merges.

The branch `review-baseline-e215542a` on GitHub points at the baseline commit and is not to be moved or deleted while the review is open.

## 9. Pending the founder

1. Confirm the reviewer and the start date.
2. Sign the confidentiality agreement.
3. Agree the confidential reporting channel.
4. **Explicitly authorize delivery.** Until then the archive stays where it was built.
5. Then send, with the archive, the supplemental evidence added after the baseline (this record as it stands on `main`, PR #565's change to the rehearsal script, and `security-review-freeze-violations.md` with the two commits it assesses; none of these is in the archive): `mantua-review-e215542a.tar.gz`, its `.sha256` file, and this record. Send the checksum by a different route from the archive if possible.
6. Production testing stays unauthorized unless the founder authorizes it separately, in writing.

Unchanged throughout: `SEEDER_LIVE` is off, the seeder holds 0 USDC, and production activation is not authorized.

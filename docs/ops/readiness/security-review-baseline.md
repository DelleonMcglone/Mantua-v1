# External security review: baseline record

Recorded 2026-12-19. This file goes to the reviewer with the archive. It says exactly what was sent, what was checked against it, and what is known to be open.

**Status: prepared, not shared.** The reviewer's identity, the start date, the confidentiality agreement and the reporting channel are pending the founder's confirmation. The archive is not to be sent until the last two are in place.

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
- the forecasting source code. It is not in scope.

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

| Check                                                                                   | Result                                                                                |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Contract unit tests (`forge test`, 19 suites)                                           | 285 pass, 0 fail (forge 1.7.1, solc 0.8.35)                                           |
| Contract fork tests on Arc Mainnet (`test/integration`)                                 | 7 pass, 0 fail                                                                        |
| Server test suite                                                                       | 4,207 pass, 0 fail, 1 skipped                                                         |
| Server typecheck                                                                        | 0 errors                                                                              |
| CI on the commit (`CI`: typecheck, lint, tests; `Browser E2E`: browser, mobile and CSP) | all succeeded                                                                         |
| Fork rehearsal, deployed stack (`lifecycle:fork-rehearsal`)                             | 21 of 21                                                                              |
| Fork rehearsal, v3 stack (`lifecycle:fork-rehearsal:v3`)                                | 24 of 24 on two runs; **1 failure in a third run** (§6, item 1)                       |
| Override rehearsal (`override:fork-rehearsal -- --self-test`)                           | 9 of 9, fork block 37,179,572 (a throwaway key; the founder's own run is still to do) |
| Keeper fork proof (`keeper:fork-proof`)                                                 | 6 of 6                                                                                |
| Frozen-model check                                                                      | 3 pass                                                                                |
| Deployed code against this source (§5)                                                  | identical executable code, all six contracts                                          |
| On-chain roles and permissions (§5)                                                     | as documented                                                                         |
| Freeze check (`review-freeze-check.sh e215542a`)                                        | the baseline itself; no change                                                        |

Not run here:

- **Slither.** It is not installed on the founder's computer. It runs in CI (`contracts.yml`) and blocks on any untriaged result. Its last run passed, on commit `4e615e15` (2026-12-19), and no file under `contracts/` differs between that commit and the baseline.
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

The build used these library revisions, which are not all pinned in the repository (§6, item 4): v4-core `46c6834`, v4-periphery `dce236d`, permit2 `cc56ad0`, solmate `89365b8`, OpenZeppelin `641ba99` (5.7.0). Full ids are in the package, §10.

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

## 6. Known open findings and limitations

The package, §9, lists 14. These were found or confirmed while preparing the baseline:

1. **The v3 fork rehearsal failed once in three runs.** In the first run, step 5b (a trader sells half a position back to the pool) ended with "trader tx reverted"; the buy before it (5a) and every other check passed, and the whole run passed twice afterwards. The fork was gone before the revert reason could be read, so the cause is not established. One possibility is the swap deadline the hook enforces, measured against the fork's clock. It is in scope (`DynamicMarketHook`, `server/src/lib/sports/market-trade-build.ts`) and the reviewer is asked to look.
2. **A kill-switch test timed out once in CI** (`server/src/middleware/kill-switch.test.ts`, 240 seconds, an open handle) and passed on rerun.
3. **`keeper:fork-proof` needs the stub environment variables** given for `npm test` in the package, §10. Without them it stops at start-up. The package does not say so.
4. **Contract libraries are not all pinned** (package §9, item 12).
5. **The founder's override rehearsal has not been run with the real keystore.** The self-test used a throwaway key.
6. **Circle credential isolation is decided, not done** (package §9, item 1).
7. **GitHub Actions stopped starting jobs twice on 2026-12-19** because of the account's billing state, and recovered. A check that never started shows as failed. This affects evidence, not code.

## 7. Change control

The freeze on security-relevant paths (package §13; the list is `scripts/security/review-freeze.paths`) starts at the baseline commit. Emergency fixes stay permitted and are disclosed to the reviewer.

Changes after the baseline, to date:

| Commit                         | What                                                                                                                                     | Frozen path? |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| PR #556 (this record's commit) | the archive builder adds its generated files through git, so the archive is identical on every machine; adds `MANIFEST.txt`; this record | no           |

`scripts/security/review-freeze-check.sh e215542abefebf281a14728fc134fe86e6ae0e9d` prints "no change" while the freeze holds, and the commits and files otherwise. Add a row here for every later change to a frozen path.

## 8. Pending the founder

1. Confirm the reviewer and the start date.
2. Sign the confidentiality agreement.
3. Agree the confidential reporting channel.
4. Then send: `mantua-review-e215542a.tar.gz`, its `.sha256` file, and this record. Send the checksum by a different route from the archive if possible.
5. Production testing stays unauthorized unless the founder authorizes it separately, in writing.

Unchanged throughout: `SEEDER_LIVE` is off, the seeder holds 0 USDC, and production activation is not authorized.

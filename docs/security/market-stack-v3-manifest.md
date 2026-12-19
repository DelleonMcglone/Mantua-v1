# Market stack v3: deployment manifest (for owner approval)

**Status: approved by the owner 2026-12-16, NOT deployed.** Next: the owner creates the recovery key (§3 step 2), then the dry run, then the owner-signed broadcast. No mainnet transaction has been sent. Every on-chain step below is signed by the owner, in the owner's own Terminal, after the owner approves this manifest. The external third-party security audit stays mandatory before live activation, whether or not v3 is deployed.

What v3 brings:

- **F-8:** finality is one-way on chain ([`f8-onchain-finality.md`](f8-onchain-finality.md)).
- **F-17:** operator recovery that works with the router ([`operator-recovery.md`](operator-recovery.md)).
- The fixes from the adversarial re-check (D-1, D-2, D-5, D-6).

## 1. Contracts

Deployed in one script run, `contracts/script/DeployMarketStackV3.s.sol`, in this order:

| #   | Contract                                     | Constructor                                                             | Notes                                                              |
| --- | -------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1   | `MarketStateRegistry`                        | `(operator = deployer, keeper = KEEPER)`                                | the deployer holds the operator seat for two calls only (rows 3–4) |
| 2   | `OperatorRecovery`                           | `(registry, primary = SEEDER, recovery = RECOVERY_KEY, delay = 259200)` | 72 hours                                                           |
| 3   | `registry.proposeOperator(OperatorRecovery)` |                                                                         | by the deployer                                                    |
| 4   | `OperatorRecovery.acceptOperatorSeat()`      |                                                                         | the seat moves; the deployer has no role from here on              |
| 5   | `DynamicMarketHook`                          | `(PoolManager, registry)` via the CREATE2 proxy `0x4e59…956C`           | salt mined so the address carries permission bits `0x28C0`         |
| 6   | `SeederLiquidityRouter` v3                   | `(PoolManager, registry, OperatorRecovery)`                             | follows the recovery contract's primary                            |

Unchanged and reused:

- PoolManager `0xee19…7636`;
- MarketFactory `0x52e8…eb93` and Resolver `0x448E…5281`;
- outcome tokens and existing markets;
- USDC `0x3600…0000`.

The script refuses to run unless:

- the chain is Arc mainnet (5042);
- `POOL_MANAGER` is `0xee19…7636`;
- the delay is between 48 hours and 30 days;
- the recovery key has no code;
- the three keys differ;
- the deployer is none of them.

After broadcasting, it checks every role below and the hook address, and stops on any mismatch.

**Simulated against Arc mainnet (2026-12-16, not broadcast):** every check passed. The addresses depend on the deployer's nonce at broadcast time, so they will differ.

### Final dry run (2026-12-16, commit `dea94404`, deployer nonce 25)

The real inputs: seeder `0x77Cb5d60837FBbCb0d7Ea2fcb4C36FFaB26781ba` (a Circle smart-contract wallet); keeper `0xcC42C2E5D269708E8263bf28c9b8Ba4Ae104D6b0`; recovery `0xCEe2aC5a89C450D81756e0b8232233475c6b5a26` (no code, nonce 0, zero balance on Arc); delay 259,200 s (72 hours). Every check in the script passed.

| #   | Transaction                                                             | Address (if sent at nonce 25)                                    | Gas           |
| --- | ----------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------- |
| 1   | create `MarketStateRegistry(0x4EF8…12C3, 0xcC42…D6b0)`                  | `0x902F0325C6CCdB0B70A9EB956081bBec7a17f276`                     | 847,415       |
| 2   | create `OperatorRecovery(registry, 0x77Cb…81ba, 0xCEe2…5a26, 259200)`   | `0xeA7140cBEEd3eeF6e46964f74a855f879d97de21`                     | 1,099,729     |
| 3   | `registry.proposeOperator(OperatorRecovery)`                            |                                                                  | 64,962        |
| 4   | `OperatorRecovery.acceptOperatorSeat()`                                 |                                                                  | 46,309        |
| 5   | CREATE2 `DynamicMarketHook(PoolManager, registry)`, salt `0x…15cd`      | `0xC5C3ac62e02a421de102C1d67a00BeA1c5cB68c0` (low bits `0x28C0`) | 2,461,088     |
| 6   | create `SeederLiquidityRouter(PoolManager, registry, OperatorRecovery)` | `0x6E77BC024D7e2a8bc0E5E5C489Fa128C07a1C258`                     | 1,528,664     |
|     | **total**                                                               |                                                                  | **6,048,167** |

Cost: **0.151 USDC** at 25 gwei (the gas price at the time), and at most 0.284 USDC at Foundry's 47 gwei assumption. The deployer holds 0.3025 USDC. The addresses hold only if the deployer sends nothing else first.

## 2. Permission assignments after deployment

| Contract                 | Role             | Address                                                                                                                                                                                                        |
| ------------------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MarketStateRegistry      | operator         | the new `OperatorRecovery`                                                                                                                                                                                     |
| MarketStateRegistry      | keeper           | `0xcC42C2E5D269708E8263bf28c9b8Ba4Ae104D6b0` (keeper key, D-188)                                                                                                                                               |
| OperatorRecovery         | primary          | the seeder `0x77Cb5d60837FBbCb0d7Ea2fcb4C36FFaB26781ba`, **or** a new wallet in an isolated Circle entity if the owner chooses that first ([`circle-credential-isolation.md`](circle-credential-isolation.md)) |
| OperatorRecovery         | recovery         | **a new offline key the owner creates** (not yet created)                                                                                                                                                      |
| OperatorRecovery         | delay            | 259,200 s (72 hours)                                                                                                                                                                                           |
| DynamicMarketHook        | none             | immutable PoolManager and registry; no owner                                                                                                                                                                   |
| SeederLiquidityRouter v3 | none             | immutable PoolManager, registry and recovery; no owner                                                                                                                                                         |
| Deployer `0x4EF8…12C3`   | none             | checked by the script                                                                                                                                                                                          |
| Resolver                 | signer, operator | unchanged: signer `0x3a28…0786` (Circle), operator the deployer                                                                                                                                                |

## 3. Owner steps before deploying

1. **Approve this manifest.**
2. **Create the recovery key**, offline, the same way as the override key (`docs/ops/readiness/settlement-override.md`, "One-time setup", steps 1–3), under the name `mantua-recovery`. It must be a different key from the override key. Keep two copies. Only its address is used below.
3. **Optional, cheaper now than later:** decide on the isolated seeder entity (Circle isolation doc, §3).
4. **Gas:**
   - Measured: 6,009,082 gas. At today's 25 gwei that is **≈ 0.15 USDC**. Foundry's own estimate assumes 50 gwei: 0.30 USDC.
   - The deployer holds 0.3025 USDC, which covers today's price with no margin for Foundry's estimate. Topping it up by **0.2 USDC** is recommended. That is a transfer, so it is the owner's call.

## 4. Deployment steps (owner, in the owner's own Terminal)

```bash
cd contracts
export POOL_MANAGER=0xee196B3F83Fe6f57E074C399DBdeFe07e1407636
export KEEPER=0xcC42C2E5D269708E8263bf28c9b8Ba4Ae104D6b0
export SEEDER=0x77Cb5d60837FBbCb0d7Ea2fcb4C36FFaB26781ba   # or the isolated seeder
export RECOVERY_KEY=<the mantua-recovery address>
```

1. **Dry run** (no transaction; Claude can run this one):

   ```bash
   forge script script/DeployMarketStackV3.s.sol --fork-url https://rpc.mainnet.arc.io --sender 0x4EF85782DE0826BeaF9B40Cc534C9aAf849312C3
   ```

2. **Broadcast** (owner; `cast` asks for the deployer keystore password):

   ```bash
   forge script script/DeployMarketStackV3.s.sol --rpc-url https://rpc.mainnet.arc.io \
     --account mantua-deployer --sender 0x4EF85782DE0826BeaF9B40Cc534C9aAf849312C3 --broadcast --slow
   ```

   `--sender` must name the deployer, so the script's "deployer holds no role" check reads the right address (re-check D-6).

3. **Record** the four logged addresses in `deploy/dynamic-market/README.md` and `docs/security/hook-deployments.md`.
4. **Verify source** with `deploy/dynamic-market/verify.sh` (Sourcify). The CREATE2 hook goes through Arcscan's web form, as before.
5. **Read back on chain** (Claude can run these):
   - `registry.operator()`, `registry.keeper()`;
   - `recovery.primary()`, `recovery.recovery()`, `recovery.delay()`;
   - `router.seeder()` must equal the primary;
   - `cast code <hook>` must be non-empty, and the hook's low address bits must be `0x28C0`.

### Deployed (2026-12-19, owner-signed, Arc Mainnet 5042)

The owner approved the six transactions above and signed them with `mantua-deployer` in their own Terminal, from main at `2e1c8d02` (#503 merged). The first attempt stopped at a wrong keystore password and sent nothing. All six transactions succeeded, at the dry-run addresses:

| #   | Transaction                    | Hash                                                                 | Block      | Address                                      |
| --- | ------------------------------ | -------------------------------------------------------------------- | ---------- | -------------------------------------------- |
| 1   | create `MarketStateRegistry`   | `0x06a259f16356f188cc43481fe6c0c29893c5ef1c07b59cad7b2e3cdb571e59ad` | 37,098,898 | `0x902F0325C6CCdB0B70A9EB956081bBec7a17f276` |
| 2   | create `OperatorRecovery`      | `0x19a92ccd0a8074168f8e9ffb98a4a44d6a4354ff3935ed4992e8c3abe30bb247` | 37,098,902 | `0xeA7140cBEEd3eeF6e46964f74a855f879d97de21` |
| 3   | `proposeOperator`              | `0x2db55bc7c3b8bb4f8352944bd2e990acc62953fac8477e5ae1f6cc58e1487be2` | 37,098,906 |                                              |
| 4   | `acceptOperatorSeat`           | `0x5da41793f428f97c0dfa4e027cc8ad937fa194ab92447e9e7a11c40dac6f3a7b` | 37,098,910 |                                              |
| 5   | CREATE2 `DynamicMarketHook`    | `0xa3223ef23fc12b7b013ad166b790f3bd14508553e71cfe57cb5adf29775a0fd0` | 37,098,913 | `0xC5C3ac62e02a421de102C1d67a00BeA1c5cB68c0` |
| 6   | create `SeederLiquidityRouter` | `0xa9a360f9c32bc10682304260b0cc173fa8e770ccff89f89d983076492dc36d7a` | 37,098,917 | `0x6E77BC024D7e2a8bc0E5E5C489Fa128C07a1C258` |

Paid: **0.1814 USDC** (4,534,181 gas at 40 gwei). The deployer has 0.1212 USDC left, at nonce 31.

Read back on chain after the deployment:

- `registry.operator()` = `OperatorRecovery`; `pendingOperator()` = zero; `keeper()` = `0xcC42…D6b0`. The deployer holds no role.
- `OperatorRecovery`: `registry()` = the new registry; `primary()` = seeder `0x77Cb…81ba`; `recovery()` = `0xCEe2…5a26`; `delay()` = 259,200 (72 hours); `locked()` = false.
- Hook: `poolManager()` = `0xee19…7636`; `registry()` = the new registry.
- Router v3: `manager()` = `0xee19…7636`; `registry()` = the new registry; `recovery()` = `OperatorRecovery`; `seeder()` = `0x77Cb…81ba`.

Source: all four are verified on Sourcify (chain 5042) with `deploy/dynamic-market/verify.sh` and solc 0.8.35. Sourcify reports `match` for both the creation and the runtime bytecode: the compiled bytecode equals what is on chain, and only the metadata hash differs (the same level as the earlier contracts). Arcscan has imported all four, the CREATE2 hook included, and shows each as "verified (partial match)" (checked 2026-12-19). No web-form upload was needed.

Nothing reads these contracts yet. Production keeps the current stack until the configuration PR in §5, which is a separate owner approval. `SEEDER_LIVE` stays unset, and the seeder is unfunded.

## 5. Configuration changes (one PR, after step 5)

| Where                                                             | Change                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/lib/v4-contracts.ts`, `DYNAMIC_MARKET_BY_CHAIN[5042]` | `registry`, `hook` → the new addresses; `operatorRecovery` → the new `OperatorRecovery` (null today)                                                                                                                                                                                                                                                                                      |
| same file, periphery                                              | `seederLiquidityRouter` → router v3                                                                                                                                                                                                                                                                                                                                                       |
| Circle Gas Station policy for the seeder wallet                   | **no change.** Circle's Gas Station has no allowed-contracts list: a network has one default policy whose only settings are spend limits and blocked addresses (Circle policy-management docs, read again 2026-12-19). Policy `93ca4d05…` sponsors calls to the new contracts under its existing limits. An earlier version of this row asked to add and remove contracts; that was wrong |
| Seeder call policy (F-15)                                         | follows the configuration automatically: operator writes go to `OperatorRecovery`                                                                                                                                                                                                                                                                                                         |
| Monitoring                                                        | `/api/ops/alerts` reads the recovery contract's state on every evaluation (`lib/sports/operator-recovery-alerts.ts`): a lock (`EmergencyPaused`), a pending change (`ChangeInitiated`; a cancel clears it) and a moved seat are critical and page through the probe; a failed read is a warning                                                                                           |

Existing markets get new pool ids from the new hook. Their old pools stay unregistered and unseeded. Seeding stays off: `SEEDER_LIVE` is not set, and the seeder is not funded.

**Done 2026-12-19** (the configuration PR): the three server changes above and the monitoring. At the switch no market was tradable on the old stack (every league's slate showed no live market), so no open trading moved. The Gas Station policy needs no change (see the table).

## 6. Checks after the configuration change

1. `npm run lifecycle:fork-rehearsal -w @mantua/server` against the deployed v3 configuration: the full lifecycle on a fork of the real contracts.
2. `npm run markets:key-check -w @mantua/server` on production: the acting operator equals the Circle seeder (through the recovery contract).
3. The halt watchdog route answers 200 with an object result, not "disabled (signer is not the registry operator)".
4. Activation checklist §A, re-ticked for the new addresses.

## 7. Rollback

| When                               | How                                                                                                                                                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before the configuration PR merges | nothing to undo: the new contracts hold no funds and nothing calls them                                                                                                                                               |
| After it merges, nothing seeded    | revert the configuration PR; the server is back on the old stack. The v3 contracts stay on chain, unused                                                                                                              |
| After seeding on v3                | the primary reclaims every v3 position (`modifyLiquidity` with negative liquidity, paid to the primary), then revert the configuration. If v3 must be neutralized, the primary or recovery key calls the global pause |
| A role is wrong after broadcast    | the script's checks stop before anything else uses the contracts; deploy again with a corrected input and abandon the first set (gas only)                                                                            |

Contracts cannot be deleted. An abandoned stack with no registered, seeded pools carries no risk.

## 8. Known residuals (accepted or for the owner)

- **Split complements:** after a lost primary, the YES/NO tokens kept from seeding stay in the lost wallet (about 90% of each seed; bounded by the exposure cap, 80 USDC under the prepared configuration). A router-custody change would fix it; it is not built.
- **Recovery pauses everything** for at least 72 hours.
- **Wrong terminal writes are permanent** (F-8 trade-off). Postponed games now stay reversible.
- **The keeper key is a raw server key.** With v3 it can end games early but never reopen them, and only the recovery key can replace it.
- **External audit:** mandatory before live activation.

## 9. Approval

The owner approves:

- [x] the contracts and permission assignments in §1–§2 — **approved by the owner 2026-12-16** (in chat). No transaction is sent until the recovery key exists and the owner signs the broadcast;
- [x] the recovery key creation (owner) — **done 2026-12-16**, address `0xCEe2aC5a89C450D81756e0b8232233475c6b5a26`; the deployer top-up was not needed;
- [x] the broadcast (§4 step 2), signed by the owner — **done 2026-12-19**, after the owner approved the final transactions and gas (in chat);
- [x] the configuration PR (§5) — **requested by the owner 2026-12-19** (in chat);
- [x] the primary: **the current seeder wallet `0x77Cb…81ba`** (owner decision 2026-12-16). Circle isolation stays open (`circle-credential-isolation.md`); moving it later uses `ReplacePrimary` with the 72-hour delay.

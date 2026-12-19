# Hook deployment verification (P5-001)

Last run: 2026-10-10T20:57:37.200Z

| Hook                | Chain      | Address                                      | Deployed | Bytecode size | Bytecode hash         | Permissions                                                      | Match |
| ------------------- | ---------- | -------------------------------------------- | -------- | ------------: | --------------------- | ---------------------------------------------------------------- | ----- |
| `DynamicMarketHook` | Arc (5042) | `0x5E9a32fb180A2ACE6a17D85eB696a27Ce5C028c0` | ✅       |        7781 B | `0x5ca87865b1bb2c5d…` | BEFORE_INITIALIZE, BEFORE_ADD_LIQUIDITY, BEFORE_SWAP, AFTER_SWAP | ✅    |

## Pinned source commits

- `DynamicMarketHook` — [DelleonMcglone/Mantua-v1@3fcfe93](https://github.com/DelleonMcglone/Mantua-v1/commit/3fcfe93bb88d2f55f16ddb4f2cf7da09834860a9)

## Notes

Mantua targets Arc Mainnet (5042) only. Hooks marked pending have no Arc deployment yet — deploying them, then re-running this verification with the address env vars set, is a launch-gating step.

Re-pinned 2026-11-04 (Task 091): the previous pin `49fbc60` was a 2026-09-22 docs-only commit that predated the Task 076 fee-model change whose bytecode is deployed at `0x5E9a…28c0` (2026-10-10, #151). `3fcfe93` is the `main` commit carrying that source; no hook-source commit follows it. The bytecode row above is from the 2026-10-10 run. The Task 076 security sign-off for the new address was closed on 2026-11-07 (`docs/security/sign-off.md` addendum E; review pass `dynamic-market-fee-review.md` §13).

Re-verified 2026-11-05 (Task 105, `verification-runs/2026-11-05-42029123155.md`, run from a GitHub runner against the public RPC): bytecode present at `0x5E9a…28c0`, 7781 B, hash `0x5ca87865b1bb2c5d…` — identical to the 2026-10-10 row — and the four permission bits match. This confirms the deployed bytecode is unchanged since the attestation; it does not by itself prove it is a build of `3fcfe93` (that is Task 076's `forge verify`).

Superseded 2026-12-19: the server uses the v3 hook `0xC5C3ac62e02a421de102C1d67a00BeA1c5cB68c0` (reviews F-8 and F-17; `docs/security/market-stack-v3-manifest.md`), verified on Sourcify (chain 5042; bytecode `match`) and shown on Arcscan as "verified (partial match)". The table above is the last run against the retired hook `0x5E9a…28c0`. Re-run `npm run verify:hooks` with `DYNAMIC_MARKET_HOOK_ADDRESS` set to the v3 hook and a pinned commit at or after `2e1c8d02` to refresh it.

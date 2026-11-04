# Hook deployment verification (P5-001)

Last run: 2026-10-10T20:57:37.200Z

| Hook                | Chain      | Address                                      | Deployed | Bytecode size | Bytecode hash         | Permissions                                                      | Match |
| ------------------- | ---------- | -------------------------------------------- | -------- | ------------: | --------------------- | ---------------------------------------------------------------- | ----- |
| `DynamicMarketHook` | Arc (5042) | `0x5E9a32fb180A2ACE6a17D85eB696a27Ce5C028c0` | ✅       |        7781 B | `0x5ca87865b1bb2c5d…` | BEFORE_INITIALIZE, BEFORE_ADD_LIQUIDITY, BEFORE_SWAP, AFTER_SWAP | ✅    |

## Pinned source commits

- `DynamicMarketHook` — [DelleonMcglone/Mantua-v1@3fcfe93](https://github.com/DelleonMcglone/Mantua-v1/commit/3fcfe93bb88d2f55f16ddb4f2cf7da09834860a9)

## Notes

Mantua targets Arc Mainnet (5042) only. Hooks marked pending have no Arc deployment yet — deploying them, then re-running this verification with the address env vars set, is a launch-gating step.

Re-pinned 2026-11-04 (Task 091): the previous pin `49fbc60` was a 2026-09-22 docs-only commit that predated the Task 076 fee-model change whose bytecode is deployed at `0x5E9a…28c0` (2026-10-10, #151). `3fcfe93` is the `main` commit carrying that source; no hook-source commit follows it. The bytecode row above is from the 2026-10-10 run and has not been re-verified against a build of the pinned commit — the next `npm run verify:hooks` from a host with Arc access should confirm, and the Task 076 security sign-off for the new address is still open (`docs/tasks/076-regular-season-fees.md`).

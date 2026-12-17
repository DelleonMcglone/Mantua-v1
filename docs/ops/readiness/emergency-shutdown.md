# Emergency shutdown procedure

Use the narrowest step that stops the problem. Each step says what it stops, what keeps running, how to check it worked, and how to undo it. The full runbook is `docs/ops/incident-runbook.md`; this page puts the funded-market steps in order.

## S1. Stop new seeder spending (capital only)

**Use when** a funding error, an unexplained balance change, a suspected seeder compromise, or any doubt about capital.

1. Fastest, with no deploy: `npm run seeder:capital -w @mantua/server -- pause "<reason>"` (writes `seeder_capital_controls`).
2. If the database is unreachable: set `SEEDER_CAPITAL_PAUSED=1` in Vercel production, then redeploy.

**Stops:** creation, seeding and rebanding: every spend.

**Keeps running:** reclaiming settled markets, which only returns capital; trading in funded markets; settlement.

**Check:** `seeder:capital status` shows paused, and the `seeder_paused` alert is raised.

**Undo:** `seeder:capital resume`, and/or remove `SEEDER_CAPITAL_PAUSED`.

## S2. Turn the seeder off entirely

Remove `SEEDER_LIVE` from Vercel production, then redeploy. Same effect as S1, made permanent until the owner sets it again.

To also stop reclaim and every seeder transaction, remove `SEEDER_WALLET_ID`: no writer exists. `MARKET_SIGNER_PRIVATE_KEY` must stay unset, as it is today, or the old raw-key path returns.

## S3. Stop trading (all writes)

**Use when** the app itself, the pools, or prices are wrong.

1. Runtime, no deploy: set the Upstash key `mantua:kill-switch` to `1`. Every instance stops within about 15 s.
2. Baseline: set `MANTUA_KILL_SWITCH=1`, then redeploy.

**Stops:** every write endpoint and the money crons (503 `KILL_SWITCH_ACTIVE`).

**Keeps running:** reads and the read-only crons, including resolution.

**Check:** any buy returns 503 `KILL_SWITCH_ACTIVE`.

**Undo:** set the key back to `0`. The baseline needs a redeploy without the variable.

## S4. Stop settlement

**Use when** a suspected bad final, a provider disagreement storm, or a signer compromise.

1. Remove `RESOLUTION_SIGNER_WALLET_ID` from Vercel production, then redeploy. With `MARKET_SIGNER_PRIVATE_KEY` also unset, the resolution cron runs as a loud 503 dry run and nothing signs. (The incident runbook §1 still names only `MARKET_SIGNER_PRIVATE_KEY`, from before D-187. Use this step.)
2. Signer compromised (owner, at a terminal): rotate the signer on chain with `cast send 0x448E16702C19fF0b0AF7b51D675Cc40f1b2D5281 "setSigner(address)" <NEW_SIGNER> --account mantua-deployer`. Also freeze the Circle wallet in the Circle console.
3. A wrong result already on chain: incident runbook §2 (mis-resolution).

## S5. Stop the keeper

Remove `KEEPER_PRIVATE_KEY`, then redeploy. Registry state stops updating; the hook keeps the last state.

If the key is compromised, the registry operator (the seeder Circle wallet) sets a new keeper. The keeper can write only the three state fields, so it cannot move money.

## S6. Model signal

Unrelated to capital: the `lifecycle-kill` workflow serves the market consensus. It has been ON since 2026-11-26 (D-178).

## After any shutdown

- Write what happened, the time, and who acted in `docs/ops/incidents/` (date-named file).
- `seeder:capital report 7` and the explorer must agree before S1 is undone.
- Commitments left `pending` or `unverified`: settle each with `seeder:capital resolve <id> failed|committed "<what the explorer shows>"`.

# Initial seeder configuration: PREPARED, NOT ACTIVE

This is the owner's requested first configuration, written down so activation is one reviewed step. **None of these variables is set in production.** Setting them, funding the seeder, or setting `SEEDER_LIVE=1` each needs the owner's explicit authorization, after the independent security review (`security-review-package.md`) and the activation checklist (`activation-checklist.md`).

## Values

```bash
# Limits (D-189 engine; amounts in USDC)
SEEDER_MIN_RESERVE_USDC=20        # never spend below this balance
SEEDER_MAX_ACTIVE_MARKETS=8       # funded, unsettled markets at once
SEEDER_DAILY_DEPLOY_USDC=80       # new capital per UTC day
SEEDER_MAX_EXPOSURE_USDC=80       # total capital in unsettled markets
SEEDER_LOW_BALANCE_ALERT_USDC=30  # alert above the reserve, before it binds
SEEDER_GAS_COOLDOWN_MINUTES=60    # engine default; pause after a Gas Station refusal

# Fund NFL only until a second outcome source exists for other leagues (G1)
SEEDER_PRIORITY={"leagueWeights":{"nfl":1},"defaultLeagueWeight":0,"rankedBonus":0,"nationalBroadcastBonus":0.5,"kickoffHalfLifeHours":24,"demandWeight":1}

# Seeder identity (Circle wallet, already the registry operator on chain)
SEEDER_WALLET_ID=945b8940-…       # the owner has the full id
SEEDER_ADDRESS=0x77cb5d60837fbbcb0d7ea2fcb4c36ffab26781ba

# The activation switch: set LAST, separately, by the owner
# SEEDER_LIVE=1
```

## What these limits mean together

- The seed per market is `MARKET_SEED_USDC`, by default 10 USDC (10,000,000 raw). Confirm the production value before activation; it is set as a sensitive variable.
- At 10 USDC a market, 8 markets is 80 USDC. The exposure cap and the market cap bind together: about 4 NFL games (two markets each).
- The seeder must hold **100 USDC** (80 to deploy + 20 reserve) to use the full limits. With less, the engine funds fewer games and never touches the reserve.
- The seeder needs no USDC for gas: Circle Gas Station pays.
- Capital returns when settled markets are reclaimed. Until then it counts against exposure, so with 80/80 a new game is funded only after an old one is reclaimed.
- Daily 80 equals exposure 80, so one day can deploy everything. A lower daily cap, such as 40, would spread risk over two days; that is the owner's call.

## Why NFL only

The NFL is the only league with a second outcome source (Sportradar, D-186). Every other league settles on ESPN alone (G1 in `dual-source-coverage.md`). A league at weight 0 is never funded, so a single-source error there costs no capital.

## Activation order (the owner)

1. The independent review is done and its findings are closed or accepted.
2. Set the limit, priority and identity variables above in Vercel production, then redeploy.
3. Check `npm run seeder:capital -w @mantua/server -- status`: limits as above, live = no.
4. Fund the seeder (100 USDC) from the owner's wallet.
5. Set `SEEDER_LIVE=1`, then redeploy.
6. Watch the first pass (`monitoring-plan.md`, first 24 hours).

## Checked

On 2026-12-17 these values were passed through the engine's own parser (`engineConfigFromEnv` in `server/src/lib/seeder-capital/engine.ts`). It read:

- reserve 20,000,000 raw; 8 markets; daily 80,000,000; exposure 80,000,000; low-balance alert 30,000,000; gas cooldown 60 minutes;
- **`live: false`**, because `SEEDER_LIVE` is absent.

Priority scores for a game one hour away: NFL 0.97, NBA 0, Premier League 0.

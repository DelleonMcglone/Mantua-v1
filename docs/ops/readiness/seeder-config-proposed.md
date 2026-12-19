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
- At 10 USDC a market, 8 markets is 80 USDC. The exposure cap and the market cap bind together: about 4 NFL games (two markets each). **Corrected 2026-12-19: this is wrong; see finding L-1 below. These limits fund 2 games.**
- The seeder must hold **100 USDC** (80 to deploy + 20 reserve) to use the full limits. With less, the engine funds fewer games and never touches the reserve.
- The seeder needs no USDC for gas: Circle Gas Station pays.
- Capital returns when settled markets are reclaimed. Until then it counts against exposure, so with 80/80 a new game is funded only after an old one is reclaimed.
- Daily 80 equals exposure 80, so one day can deploy everything. A lower daily cap, such as 40, would spread risk over two days; that is the owner's call.

## Verified meaning and enforcement (2026-12-19, D-192.8)

Each limit was traced in the code and run through the engine's own policy functions (`engineConfigFromEnv`, `decideCommitment`, `afterCommitment`) with the values above. The limits are enforced on the server, in one place, before any transaction is sent. They are not on-chain limits.

| Limit                               | What it means in the code                                                                                                                                                            | Enforced by                               | Checked                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `SEEDER_MIN_RESERVE_USDC=20`        | a commitment is refused if the verified on-chain balance, minus every in-flight reservation, minus this commitment, would fall below 20 USDC                                         | `decideCommitment` → `reserve_floor`      | balance 100: the commitment that would leave 10 USDC is refused; fork rehearsal check 2 |
| `SEEDER_MAX_ACTIVE_MARKETS=8`       | at most 8 distinct markets with a commitment that is reserved, committed or unverified (not yet reclaimed)                                                                           | `decideCommitment` → `max_active_markets` | with 8 active the next is refused, whatever the balance                                 |
| `SEEDER_DAILY_DEPLOY_USDC=80`       | the sum of commitments reserved since 00:00 UTC, measured spend where known and the reservation otherwise. Reclaimed capital still counts for that day; a failed commitment does not | `decideCommitment` → `daily_limit`        | with 80 deployed today and all of it reclaimed, the next is still refused               |
| `SEEDER_MAX_EXPOSURE_USDC=80`       | in-flight reservations plus measured spend of committed, unreclaimed commitments                                                                                                     | `decideCommitment` → `exposure_limit`     | with 80 out, the next is refused                                                        |
| `SEEDER_LIVE` absent                | nothing is reserved and no transaction is sent                                                                                                                                       | state `not_activated`, checked first      | parsed `live: false`; every commitment refused                                          |
| balance not verified                | nothing is committed                                                                                                                                                                 | `balance_unverified`                      | refused                                                                                 |
| combo allocation                    | 0 markets, 0 USDC unless `SEEDER_COMBO_*` is set (review F-10)                                                                                                                       | `decideAllocation`                        | parsed as 0 / 0 / 0                                                                     |
| `MARKET_SEED_USDC` (10 USDC)        | the seed's size parameter, **not** the amount spent per market (see L-1). The environment schema refuses a value above 50 USDC                                                       | `server/src/env.ts`                       | the production value is sensitive and was not read                                      |
| `SEEDER_PRIORITY` (NFL 1, others 0) | a league at weight 0 scores 0 and is never funded                                                                                                                                    | `planFunding`                             | scores on 2026-12-17: NFL 0.97, NBA 0, Premier League 0                                 |

Whole games only: a game's markets are all reserved first, and a game that does not fit is skipped.

### Finding L-1: these limits fund 2 games, not 4

"What these limits mean together" above assumes 10 USDC leaves the seeder per market. It does not:

- **The engine reserves 18 USDC per market**, the seed's spend ceiling (`seedSpendCeiling`: 4 × the target liquidity of 4.5 USDC). The reservation is what the limits are checked against before a market is funded.
- **A 10 USDC seed spends about 12.2 USDC per market**, measured on the fork against the deployed contracts (12.55 and 11.91 USDC on 2026-12-19). Nearly all of it returns at reclaim (24.11 of 24.46 USDC in the same run).

So, with 100 USDC in the seeder and 20 / 8 / 80 / 80:

| Pass               | State before                                   | Result                                                                                                        |
| ------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| first              | balance 100, nothing out                       | 4 markets reserved (72 USDC), the fifth refused by the reserve floor: **2 games funded**, about 49 USDC spent |
| later the same day | balance about 51, 4 markets, about 49 USDC out | one market fits, the second does not (reserve floor), so no further game is funded                            |
| later days         | the same, with nothing deployed that day       | the same: no further game until a market is reclaimed                                                         |

The limits are therefore **safer than described, not weaker**: at most 4 markets and about 49 USDC are out, and about 51 USDC stays in the wallet. The 8-market cap and the 80 USDC caps never bind at this balance.

If the founder wants 4 games (8 markets) live at once, the limits would need to cover the reservations: exposure and daily about 144 USDC (8 × 18), and a balance of about 164 USDC (144 + 20), of which about 98 USDC would be out. That is a different capital decision from D-192.9 and is not proposed here. Nothing was changed.

**Decided 2026-12-19 (founder, D-192 addendum): keep 20 / 8 / 80 / 80 and the 10 USDC seed, knowing they fund 2 games at a time.** The condition on D-192.8 is met.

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

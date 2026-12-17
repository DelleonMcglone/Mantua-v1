# Dual-provider outcome verification by league: scope, gaps, remediation

Checked against the code on main, 2026-12-17. Settlement safeguards were **not** changed; everything below is a proposal.

## Scope today

| League(s)                                                                                                                                                                                                         | Primary | Second source                                                     | Policy                                                   | Notes                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| NFL                                                                                                                                                                                                               | ESPN    | **Sportradar** (D-186; `SPORTRADAR_API_KEY` is set in production) | Both must agree, but **fails open** to one source        | Falls back to ESPN alone when Sportradar is down, unset, or on a `?dates=` backfill (`server/src/lib/sports/cron-resolution.ts:98`, `:110-127`) |
| The other 16 schedule leagues (NBA, WNBA, NHL, MLB, MLS, Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Liga MX, Champions League, Europa League, college football, men's and women's college basketball) | ESPN    | **None**                                                          | `single-source` (`market-resolution.ts:123-127`, `:178`) | The "second read" is ESPN's own stored row read again, not an independent provider                                                              |

No second provider is approved for any league but the NFL. The data-source registry (D-185, D-186) clears Sportradar for the NFL only, and the owner's rule is to add no paid service without authorization.

## Gaps

| ID  | Severity | Gap                                                                                                                                                                                                                                                    | Where                                                      |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| G1  | **High** | No independent check of the final for 16 leagues; one wrong ESPN final settles a market wrongly                                                                                                                                                        | `market-resolution.ts:123-127`, `:178`                     |
| G2  | Medium   | Voids (cancelled, postponed, abandoned) act on a single read, before the stale-data check                                                                                                                                                              | `market-settle.ts:58-61`; `lib/schedule/ingest.ts:205-211` |
| G3  | Medium   | Soccer AET or penalties is found only from the short status text: `STATUS_FINAL_AET` and `STATUS_FINAL_PEN` both map to "final", and the 90-minute score is never stored. Such games are held for a person, who must find the 90-minute score by hand. | `lib/schedule/espn-schedule.ts:114-115`                    |
| G4  | Low      | Only the 7 most recent held days are re-read; an older held game is never retried automatically                                                                                                                                                        | `market-run.ts:132`, `:160-163`                            |
| G5  | Medium   | The NFL check fails open: a Sportradar outage quietly returns the NFL to one source                                                                                                                                                                    | `cron-resolution.ts:98`, `:110-127`                        |

## Proposed remediation, in order

1. **G1, now, at no cost.** Fund NFL markets only at activation: `SEEDER_PRIORITY` with every other league at weight 0 (see `seeder-config-proposed.md`). A market that is never funded cannot be bought, so a wrong single-source final costs nothing. This is configuration, not a code change.
2. **G5.** Hold an NFL resolution when Sportradar is unavailable, instead of resolving on ESPN alone. Release it when Sportradar answers or after an override. Code change to `cron-resolution.ts`; needs the owner's approval, because it changes a settlement safeguard.
3. **G2.** Require a void to be seen on two reads at least N minutes apart (the stale-check spacing) before acting. Code change; needs approval.
4. **G3.**
   - Carry ESPN's status _name_ (`STATUS_FINAL_AET`, `STATUS_FINAL_PEN`) into `events.final_detail`, instead of relying on the short text.
   - Store the 90-minute score when the feed gives it.
   - Until then soccer stays held for a person. That is safe but slow.
5. **G4.** Re-read every held game until it settles or is overridden, not just the last 7 days. Code change; low risk.
6. **G1, before any non-NFL league is funded.** A second provider per league needs the owner's choice and a cleared data-source registry entry. Options:
   - Sportradar's other sports (paid);
   - a free official league feed, where its terms allow.

   Until then a non-NFL market stays unfunded, or is settled by a person through `RESOLUTION_OPS_KEY`.

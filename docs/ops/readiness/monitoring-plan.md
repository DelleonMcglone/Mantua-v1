# Operational monitoring plan: funded markets

Builds on `docs/ops/monitoring.md` (the three reads, latency budgets, paging policy R-010). It adds what funded markets need. No paid service is added: everything below reads what Mantua already records, or GitHub Actions and cron-job.org, which are already in use.

## What to watch

| Signal                                                       | Source                                                                            | Normal                  | Act when                        | Action                                                              |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------- | ----------------------- | ------------------------------- | ------------------------------------------------------------------- |
| `seeder_balance_low`                                         | `/api/ops/alerts`; `event: "alert"` log                                           | absent                  | balance < 30 USDC               | top up (owner) or accept fewer markets                              |
| `seeder_unexplained_balance_change`                          | same                                                                              | absent                  | any                             | S1 pause, then reconcile with the explorer                          |
| `seeder_commitment_unverified` / `seeder_balance_unverified` | same                                                                              | absent                  | lasts more than 2 h             | `seeder:capital status`, then `resolve`                             |
| `seeder_partial_funding`                                     | same                                                                              | absent                  | any                             | check the market on the explorer; it stays unbuyable until funded   |
| `seeder_gas_station_exhausted`                               | same                                                                              | absent                  | any                             | Circle console: the Gas Station balance and policy                  |
| `seeder_paused`                                              | same                                                                              | absent                  | unexpected                      | find who paused, and why                                            |
| `seeder_reclaim_incomplete` (F-12)                           | same                                                                              | absent                  | twice for one market            | check the market on the explorer; the next pass retries             |
| `halt_watchdog_blocked` (critical)                           | `event: "alert"` log; `/api/cron/halt-watchdog` returns 500                       | absent                  | any                             | a finished pool is tradeable: pause it by hand, then fix the signer |
| `halt_watchdog_failed` (critical)                            | same                                                                              | absent                  | any                             | read the failure; pause by hand if a pause failed                   |
| Override proposals (F-11)                                    | audit rows `override proposed`                                                    | only yours              | any you did not make            | cancel it (`/override/cancel`), then rotate `RESOLUTION_OPS_KEY`    |
| Resolution disagreements (NFL two-source)                    | `resolution_reviews` (state `DISPUTED` / `MANUAL_REVIEW`), resolution cron output | 0                       | any                             | hold; manual check; S4 if a pattern                                 |
| Single-source resolutions on a funded market                 | `resolution_reviews.policy` = `single-source`                                     | 0 (non-NFL at weight 0) | any                             | S1; a config error                                                  |
| Held resolutions (AET, penalties, stale)                     | resolution cron output                                                            | few                     | older than 24 h                 | settle by hand with `RESOLUTION_OPS_KEY`                            |
| Markets created but not funded                               | `markets` where `funded_at` is null                                               | 0 after a pass          | more than 1 pass                | `seeder:capital status`                                             |
| Exposure and active markets                                  | `seeder:capital status`                                                           | ≤ 80 USDC, ≤ 8          | at the cap for more than 3 days | reclaim not running? check the reclaim summary                      |
| Cron health                                                  | cron-job.org (live-sync every 5 min, schedule-sync), Vercel logs                  | 200s                    | a job disabled or 5xx           | re-enable (cron-job.org disables after failures)                    |
| Neon quota and Actions billing                               | Neon console, GitHub billing                                                      | healthy                 | any warning                     | both have stopped Mantua before                                     |

## Cadence

- **First 24 hours after activation:** check `seeder:capital status` and `/api/ops/alerts` every 2 hours while awake, and after each game ends. Use the checklist's section D.
- **Then daily:** `seeder:capital report 1`; the alerts; the held resolutions.
- **Weekly:**
  - `seeder:capital report 7` against the explorer;
  - the `prospective-report`, `shadow-report` and `schedule-elo-report` workflows;
  - the share of NFL `resolution_reviews` reaching `VERIFIED` without dispute.

## Who

The owner is the only person who funds, pauses for good, rotates keys or overrides settlement. An agent may read, report and run `seeder:capital pause` (S1) when an alert in the table says so. It reports that at once and never resumes on its own.

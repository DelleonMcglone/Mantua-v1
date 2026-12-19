# Recovery test and independent backup proposal (D-191 item 4, E-5)

Written 2026-12-19. **The restore test was run on 2026-12-19 and
passed** (section 5). It used one temporary branch, which was deleted.
Nothing else was provisioned.

Prices below were read on 2026-12-19 from neon.com/pricing,
neon.com/docs/introduction/plans, developers.cloudflare.com/r2/pricing,
backblaze.com/cloud-storage/pricing and the GitHub Actions billing page.

## 1. What exists today

| Capability                           | State                                                                                                          | Evidence                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Neon instant restore (point in time) | **Set to 6 hours** on the production project. Launch allows up to 7 days                                       | Neon console, Backup & Restore, read 2026-12-19           |
| Neon snapshots                       | **None, and no schedule set.** Available on Launch at $0.09 per GB-month                                       | Neon console, read 2026-12-19                             |
| A copy outside Neon                  | None                                                                                                           | No dump workflow in `.github/workflows`; no backup secret |
| Partial re-creation                  | The odds archive can be reloaded (`odds-restore` workflow); team history can be re-ingested (`history-ingest`) | Workflows                                                 |
| What cannot be re-created            | Users, chats, fills, the ledger, forecasts and their outcomes, the experiment evidence, settlement reviews     | n/a                                                       |
| A tested restore                     | Done once, 2026-12-19 (section 5)                                                                              | Section 5                                                 |

So recovery today depends entirely on one provider and one account, with
a window of 6 hours. A deleted
project, a lost account or damage noticed after the window has no
recovery path.

## 2. The restore test (approved: one temporary branch)

Read-only against production. It creates one child branch, checks it,
and deletes it.

1. In the Neon console (Vercel → Storage → `neon-almond-candle` → Open in
   Neon), note the history window and any snapshot schedule.
2. Create one branch from the production branch at a time one hour in
   the past. Name it `restore-test-2026-12`. Record the time taken.
3. Connect to the branch (its own connection string, never stored in the
   repository) and run the checks:
   - `npm run coverage:report -w @mantua/server` with the branch URL: the
     counts should match production's report for the same hour.
   - Row counts for `users`, `market_fills`, `ledger_events`, `forecasts`,
     `forecast_outcomes`, `resolution_reviews`.
   - Latest `drizzle` migration equals production's (0089).
   - The append-only triggers exist (an attempted `DELETE` on
     `ledger_events` inside a rolled-back transaction is refused).
   - `SELECT pg_database_size(current_database())`, for the cost table.
4. Delete the branch. Confirm the branch list is back to what it was.
5. Record: time to create, time to first query, whether every check
   matched, the database size.

Cost of the test: a child branch is billed only on its own changes
(none), and Launch includes 10 branches. Compute at $0.106 per CU-hour
for under an hour. Expected total: well under $1.

What the test does not prove: recovery from loss of the Neon project or
account. That is what section 3 is for.

## 3. Independent encrypted backup: proposal

Not built. Needs approval because it adds storage and a recurring cost.

### Design

- A scheduled GitHub Actions workflow runs `pg_dump --format=custom`
  against production through a **read-only role** (to be created; today's
  secret is the application role).
- The dump is encrypted in the runner with `age` to a public key. The
  private key is held by the owner offline, never in GitHub, never in
  the storage account. A stolen bucket or a compromised repository
  cannot read a backup.
- The encrypted file goes to object storage in a separate account from
  Neon, Vercel and GitHub, with a write-only credential and object lock
  (no overwrite or delete before expiry).
- Retention: 7 daily, 4 weekly, 12 monthly (23 copies). Retention of
  personal data in backups must follow D-191 item 7 and the deletion
  design (erasures are replayed after a restore).
- A monthly job restores the latest dump into a temporary Neon branch,
  runs the section 2 checks and deletes the branch. A failed or missing
  backup raises the existing ops alert.

### Recurring cost

The database measured 5,186 MB on 2026-12-19 (section 5). Costs per GB
of dump, 23 copies kept, compression ignored (so these are upper
bounds):

| Database size | Stored (23 copies) | Backblaze B2 ($0.00695/GB-month, first 10 GB free) | Cloudflare R2 ($0.0185/GB-month from 2027, first 10 GB free) | Neon snapshots instead ($0.09/GB-month, same provider) |
| ------------- | ------------------ | -------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| 2 GB          | 46 GB              | about $0.25                                        | about $0.67                                                  | about $4.14                                            |
| 5 GB          | 115 GB             | about $0.73                                        | about $1.94                                                  | about $10.35                                           |
| 10 GB         | 230 GB             | about $1.53                                        | about $4.07                                                  | about $20.70                                           |

Other costs:

- GitHub Actions: a dump of this size takes a few minutes a day at
  $0.006 per minute, roughly $1 to $2 a month, inside the plan's included
  usage if it is not already spent. Actions has been billing-blocked
  twice (2026-11-25, 2026-11-29); a backup that depends on it inherits
  that risk, so the alert on a missed backup matters.
- Neon egress: 500 GB a month is included; daily dumps of 10 GB use 300.
- The monthly restore test: under $1.
- Raising the Neon history window from 1 day to 7, if it is at 1:
  $0.20 per GB-month of retained change history. Depends on the write
  rate, not measured.

**Recommendation:** B2 or R2 with `age` encryption, the retention above,
and the monthly restore. Expected recurring cost under $5 a month at any
plausible size. Neon snapshots alone are not independent: they share the
provider and the account.

### Decisions for the owner

1. Approve the backup (storage provider and the recurring cost).
2. Who holds the `age` private key, and where the second copy lives.
3. The retention schedule, with D-191 item 7 in mind.
4. Whether to raise the Neon history window to 7 days now.

## 5. Restore test result, 2026-12-19

Run through the Neon console, reached from the owner's Vercel session.
Project `neon-almond-candle`, production branch `main` (compute
`ep-old-bread-ahsx50af`). No connection string or password was read; the
checks ran in the console's SQL editor.

| Step                                                                                | Result                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch `restore-test-2026-12` created from `main` at 05:10 ET, one hour in the past | Created in 0.74 s                                                                                                                                                                                             |
| First query on the branch (cold compute)                                            | Answered; the query itself took 351 ms                                                                                                                                                                        |
| Row counts, branch against production an hour later                                 | `users` 5 = 5, `market_fills` 0 = 0, `ledger_events` 1 = 1, `forecasts` 2,637 = 2,637, `forecast_outcomes` 0 = 0, `resolution_reviews` 208 = 208, `events` 16,095 against 16,096 (one game added in the hour) |
| Schema                                                                              | 130 public tables, 64 triggers, latest migration row 90: identical on both                                                                                                                                    |
| Append-only trigger                                                                 | `DELETE FROM ledger_events` inside a transaction was refused ("the portfolio ledger is append-only") and rolled back                                                                                          |
| Database size                                                                       | 5,186 MB                                                                                                                                                                                                      |
| Branch deleted                                                                      | Yes. The project is back to one branch.                                                                                                                                                                       |

Not run: the coverage report against the branch, because that needs the
branch's connection string, which was deliberately not read.

### What the test showed

1. A point-in-time copy inside the window is fast and faithful.
2. **The window is 6 hours.** Damage noticed the next morning cannot be
   undone from history. This is the main finding.
3. No snapshot exists and none is scheduled.
4. The production branch is not marked protected in Neon.
5. At 5.2 GB, the section 3 table's middle row applies: about $0.73 a
   month on B2 or $1.94 on R2 for 23 copies, before compression.

### Cheapest improvements, for the owner (none made)

| Change                                       | Where                                     | Cost                                                                     |
| -------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| Raise the history window to 7 days           | Neon console, Backup & Restore, Configure | $0.20 per GB-month of retained change history; depends on the write rate |
| A daily Neon snapshot, kept 7 days           | Same page, Edit schedule                  | About 5.2 GB x 7 x $0.09 = about $3.30 a month at most                   |
| Mark `main` protected                        | Neon console, Settings                    | None                                                                     |
| The independent encrypted backup (section 3) | New storage account                       | Under $5 a month                                                         |

The first three still sit inside Neon and the same account. Only the
fourth survives losing them.

## 6. Settings changed, 2026-12-19 (owner approved)

After the test the owner approved two changes, made in the Neon console
the same day and read back afterwards:

| Setting                                  | Before        | After                                                                                       |
| ---------------------------------------- | ------------- | ------------------------------------------------------------------------------------------- |
| History window (applies to all branches) | 6 hours       | **7 days**                                                                                  |
| `main` branch protection                 | Not protected | **Protected**: the branch, its compute and the project cannot be deleted, archived or reset |

The longer window is billed at $0.20 per GB-month of retained change
history. The amount depends on the write rate and will show on the next
Neon invoice; it was not estimated. The window fills forward from the
change: a full 7 days of history exists from 2026-12-26.

To undo either: Neon console, Settings, Postgres (history window) or
General (branch protection).

### Snapshot schedule (owner asked, 2026-12-19)

A snapshot of `main` is now taken **daily at 00:00 UTC and deleted after
7 days**. Set in the Neon console (Backup & Restore, Edit schedule) and
read back. No weekly or monthly copies are kept. The first snapshot is
due at the next 00:00 UTC; none existed when this was written.

Cost: $0.09 per GB-month. At 5.2 GB and seven copies, about $3.30 a
month at most.

A restore from a snapshot creates a new root branch, and point-in-time
restore is not available on a branch made that way (Neon's
documentation). A snapshot restore has not been tested.

Still not done, and still the owner's: the independent encrypted backup
in section 3. History, snapshots and the database all sit with one
provider and one account.

## Rollback

This PR is a document. The test, when run, leaves nothing behind.

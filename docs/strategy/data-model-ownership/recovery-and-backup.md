# Recovery test and independent backup proposal (D-191 item 4, E-5)

Written 2026-12-19. **The restore test has not been run.** It needs the
Neon console or a Neon API key, and neither was available: the browser
was signed in to neither Neon nor Vercel, and no Neon key is stored on
the build machine or in the repository's secrets. Nothing was
provisioned.

Prices below were read on 2026-12-19 from neon.com/pricing,
neon.com/docs/introduction/plans, developers.cloudflare.com/r2/pricing,
backblaze.com/cloud-storage/pricing and the GitHub Actions billing page.

## 1. What exists today

| Capability                           | State                                                                                                          | Evidence                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Neon instant restore (point in time) | Included on the Launch plan. Default window 1 day, maximum 7 days                                              | Neon plans page. **The window set on the production project has not been read.** |
| Neon scheduled snapshots             | Available on Launch at $0.09 per GB-month. **Whether any is configured has not been read.**                    | Neon plans page                                                                  |
| A copy outside Neon                  | None                                                                                                           | No dump workflow in `.github/workflows`; no backup secret                        |
| Partial re-creation                  | The odds archive can be reloaded (`odds-restore` workflow); team history can be re-ingested (`history-ingest`) | Workflows                                                                        |
| What cannot be re-created            | Users, chats, fills, the ledger, forecasts and their outcomes, the experiment evidence, settlement reviews     | n/a                                                                              |
| A tested restore                     | Never done                                                                                                     | n/a                                                                              |

So recovery today depends entirely on one provider and one account, with
a window of at most 7 days, and it has never been exercised. A deleted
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

The database size is not yet measured (section 2, step 3). Costs per GB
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

## 4. To run the restore test

Either sign in to Vercel in the browser so the Neon console can be
opened from Storage, or put a Neon API key where the test can read it.
The test then takes about fifteen minutes.

## Rollback

This PR is a document. The test, when run, leaves nothing behind.

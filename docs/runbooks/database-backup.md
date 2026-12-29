# Independent encrypted database backup

D-191 item 4. Built 2026-12-19. **Off until the owner sets it up**: the
workflow does nothing while the repository variable `DB_BACKUP` is not 1.

Background and costs: `docs/strategy/data-model-ownership/recovery-and-backup.md`.

## Status and conditions (D-191 addendum, 2026-12-19)

**Off. No production data has been uploaded.** `DB_BACKUP` is `0`.

A production backup is not authorized until all four are ready, and the
owner then says so:

1. Retention clearance: storage and retention rights confirmed per
   source (D-191 item 7) and for users' personal data.
2. Credential configuration: the bucket, its token, the three secrets.
   Done except `BACKUP_DATABASE_URL` (the `backup_reader` role has no
   password yet).
3. Independent missed-backup monitoring, alerting at 26 hours (built;
   `DB_BACKUP_MONITOR` is off).
4. The isolated restore procedure, proven on synthetic data. Proven
   2026-12-19 (results below), with the open items listed there.

**Paused.** The synthetic test finished on 2026-12-19 and the owner
closed this work until they resume production backup preparation.
Nothing here runs on a schedule that stores data.

The 7 day, 35 day and 400 day windows are **provisional**. Lock rules
are not enabled for any tier until contractual and privacy requirements
are verified. The Neon snapshot schedule is separate and unchanged.

## What it does

`.github/workflows/db-backup.yml`, daily at 08:20 UTC or by hand:

1. Checks the settings. Refuses the pooled host, the owner role, a role
   that can create objects, and anything that is not an `age` public key.
2. `pg_dump --format=custom` through a read-only role, piped straight
   into `age`. The plain dump never touches the runner's disk.
3. Rejects the result if it is not an `age` file or is under 50 MB.
4. Uploads it to an S3-compatible bucket outside Neon, Vercel and GitHub:
   `daily/` every day, also `weekly/` on Sundays and `monthly/` on the 1st.

What cannot happen from GitHub, by design:

- **Reading a backup.** Only the public key is there. The private key is
  the owner's, offline.
- **Deleting or overwriting a backup**, once the bucket's lock rules are
  on. They are not enabled (step 2d), so today the upload token could do
  both; see the accepted limitation there.

## Owner setup (once)

Done so far: the encryption key (step 1) and the database role without
a password (step 3). The rest needs the owner's sign-in or a secret.

### 1. Encryption key

**Done 2026-12-19.** A classic `age` key pair (`age-keygen -pq=false`;
the runner's `age` and the workflow's check do not accept the newer
post-quantum key type). The public key is the repository variable
`BACKUP_AGE_RECIPIENT`. The private key is on the owner's Mac only: the
file `~/.config/mantua/backup-age.key` and the Keychain item
`mantua-backup-age-key`.

**Required before any production backup (owner):** a second copy of the
private key, offline, on a separate physical device (for example an
encrypted USB drive or a printed copy kept apart from the Mac). Both
copies today are on one machine. **If every copy is lost, every backup
is unreadable.**

### 2. Storage: Cloudflare R2 (owner's choice, 2026-12-19)

Backblaze B2 was chosen first; its sign-up refused the owner, so the
owner switched to R2.

**Created 2026-12-19, read back the same day:** bucket
`mantua-db-backup` (Eastern North America, Standard class), no custom
domain, public development URL disabled; lifecycle rules `daily-7d`,
`weekly-35d`, `monthly-400d` and `synthetic-1d` (prefix `synthetic`,
1 day, for the synthetic test); no lock rule. The repository variables
`BACKUP_S3_ENDPOINT` and `BACKUP_S3_BUCKET` are set. The API token
`mantua-db-backup` (Object Read & Write, this bucket only) was created
the same day and its two values are in the two secrets. The bucket
holds only the synthetic test's objects, which the 1 day rule removes.

Steps a to c proceed now (owner, 2026-12-19). No production data is
uploaded until storage and retention rights are confirmed.

a. **Bucket.** R2 object storage, Create bucket. Name
`mantua-db-backup`, location Automatic, default storage class Standard.
Buckets are private by default: leave the public development URL and
custom domains off. Use a bucket used for nothing else.

b. **Lifecycle rules** (bucket, Settings, Object lifecycle rules, Add
rule), one per row, action "delete objects":

| Rule name      | Prefix     | Delete after |
| -------------- | ---------- | ------------ |
| `daily-7d`     | `daily/`   | 7 days       |
| `weekly-35d`   | `weekly/`  | 35 days      |
| `monthly-400d` | `monthly/` | 400 days     |

Removal usually follows within 24 hours of the expiry.

c. **API token** (R2 object storage, Overview, Account details, Manage
next to API tokens, Create Account API token): permission **Object Read
& Write**, applied to the one bucket only, no expiry, no IP filter
(GitHub's runners have no fixed address). This is the most restrictive
credential R2 offers: it has no write-only permission, so the token can
also read and list that bucket. That does not expose a backup: the
content is encrypted and the private key is not in Cloudflare. The page
shows the Access Key ID and the Secret Access Key once; they go straight
into the two GitHub secrets. The account id in the endpoint
`https://<account id>.r2.cloudflarestorage.com` is on the same page.

d. **Lock rules: not enabled.** (bucket, Settings, Bucket lock rules)

No lock rule is added for any tier until contractual and privacy
requirements are verified (owner, 2026-12-19). A locked object cannot be
deleted or overwritten by anyone until its period ends, so a locked copy
could not be removed early to honour a deletion or a source's retention
limit. If they are cleared later, the rules would mirror the lifecycle
table. Cloudflare's documentation says a lock takes precedence over a
lifecycle delete and the longest overlapping rule wins; this is to be
confirmed on synthetic data (below). Whether a rule can be shortened
once objects are under it is part of that test.

**Accepted limitation and its risk (owner, 2026-12-19).** The token can
read, list, overwrite and delete objects in this one bucket. With no
lock rule, anyone holding the two GitHub secrets, or a workflow change
that reaches them, could delete or replace every backup. They could not
read one: the content is encrypted and the private key is not in GitHub
or Cloudflare. What limits the risk: the token is scoped to one bucket;
the secrets are readable only by workflows on this repository; the
workflow has no delete or list call and a test asserts that; object
names are unique per run so a normal run cannot overwrite; Neon's own
history and snapshots are a separate copy.

#### Compatibility with the workflow (checked 2026-12-19)

- The upload is `aws s3 cp --endpoint-url`, which R2 supports.
- Region: the workflow falls back to `auto` when the endpoint is not a
  Backblaze one. R2 expects `auto`. `BACKUP_S3_REGION` stays unset.
- The two checksum settings are already `when_required`.
- The object keys match the prefixes above.
- Object names are unique per run (`mantua-<time to the second>-r<run
id>a<attempt>.dump.age`), so a rerun or a manual run on the same day
  stores a second copy beside the first and overwrites nothing. The
  workflow also refuses a name that already exists and reads the stored
  size back after each upload.
- Proven on synthetic data 2026-12-19: a single-part upload, the
  refusal to overwrite, and the size read back. Not proven until the
  first authorized run: a multipart upload, which a file the size of
  the production dump needs.

### 3. Read-only database role

**Created 2026-12-19** on production (`main`), without a password and
unable to sign in:

```sql
CREATE ROLE backup_reader NOLOGIN;
GRANT pg_read_all_data TO backup_reader;
```

Read back the same day: no login, not a superuser, cannot create roles
or databases, member of `pg_read_all_data` only; can read `public` and
`drizzle`; cannot insert, delete, or create anything.

Still the owner's: give it a password and let it sign in. In the Neon
SQL editor on `main`, with a long random password from a password
manager:

```sql
ALTER ROLE backup_reader LOGIN PASSWORD '<password>';
```

The connection string for `BACKUP_DATABASE_URL` is then
`postgresql://backup_reader:<password>@<direct host>/neondb?sslmode=require`.
Use the **direct** host shown under Connect with pooling switched off
(no `-pooler` in the name).

To remove the role: `DROP ROLE backup_reader;`

### 4. GitHub settings

| Kind               | Name                          | Value                                                                     |
| ------------------ | ----------------------------- | ------------------------------------------------------------------------- |
| Secret             | `BACKUP_DATABASE_URL`         | The `backup_reader` connection string                                     |
| Secret             | `BACKUP_S3_ACCESS_KEY_ID`     | The R2 token's Access Key ID                                              |
| Secret             | `BACKUP_S3_SECRET_ACCESS_KEY` | The R2 token's Secret Access Key                                          |
| Variable           | `BACKUP_AGE_RECIPIENT`        | The `age1...` public key                                                  |
| Variable           | `BACKUP_S3_ENDPOINT`          | `https://<account id>.r2.cloudflarestorage.com`                           |
| Variable           | `BACKUP_S3_BUCKET`            | `mantua-db-backup`                                                        |
| Variable           | `BACKUP_PG_VERSION`           | Only if the server is newer than 17                                       |
| Vercel env (owner) | `DB_BACKUP_MONITOR`           | `1` after the first authorized backup has reported                        |
| Variable           | `DB_BACKUP`                   | `0` now. `1` only after the owner authorizes the first backup and restore |

### 5. First run (needs the owner's authorization)

`DB_BACKUP` stays `0` until the configuration above is complete,
retention is cleared, and the owner authorizes the first backup and an
isolated restore. Then: set it to `1`, run `db-backup` by hand (the
summary shows the size, the SHA-256 and the object keys), and do the
restore check below, into a temporary Neon branch, before relying on it.

## Local recovery drill

Run `bash .github/scripts/db-recovery-drill.sh` from the repository root
as an unprivileged user with project dependencies installed. Put PostgreSQL
16 server and client binaries, age, Node and shasum on PATH. The drill
creates a private socket-only cluster and disposable identity under /tmp.
It accepts no arguments and uses generated records. It checks readback,
wrong keys, truncation, restored constraints and history, data corruption
and replay of simulated deletions. It removes the cluster and key on exit.
This cannot establish R2 retention, Neon access or production recovery times.

## Restore

On the key holder's machine, download the approved object and verify its
identity and integrity against the backup record. Run the following in a
private working directory with a new empty database as the target.
Discard the target on any failure, including a decryption failure.

```bash
set -euo pipefail
age --decrypt --identity mantua-backup.key mantua-20261219T082013Z-r123a1.dump.age |
  pg_restore --single-transaction --exit-on-error --no-owner --no-acl \
    --dbname "<connection string of an empty database>"
```

Restore into a new, empty Neon branch or project, never over `main`.
Compare row counts for `users`, `ledger_events`, `forecasts`,
`resolution_reviews` and `events` against the backup snapshot when available.
Check the latest migration, trigger and table counts for that version.
The 2026-12-19 baseline had 64 triggers and 130 public tables.
Before reopening access, replay user erasures and applicable source purges
since the backup and verify the deleted records remain absent.

## Restore check (monthly, owner)

The private key is not in GitHub, so this is not automated. Once a month:
download the newest `daily/` object, restore it into a temporary Neon
branch as above, compare, delete the branch and the plain file.

## Synthetic test (before any production backup)

The `db-backup-synthetic` workflow, run by hand. Made-up rows only, a
key pair made for the run and thrown away with it, and a `synthetic/`
prefix. It never connects to production and does not use the real key.
It uploads through the same script as the real backup.

Owner, in the bucket's settings before running it: a lifecycle rule
`synthetic-1d` deleting `synthetic/` and `synthetic-lock/` after 1 day;
and, for the lock check only, a lock rule `synthetic-lock-1d` on
`synthetic-lock/` for 1 day.

| Check        | How                                                                      | Pass                                                                                 |
| ------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Upload       | Dump a scratch Postgres with generated rows, encrypt, upload             | Object present, size and SHA-256 match                                               |
| No overwrite | Upload the same name twice                                               | Second attempt refused by the workflow's own check                                   |
| Restore      | Download, decrypt, `pg_restore` into a second scratch database           | Row counts and a checksum of the rows match                                          |
| Lifecycle    | A 1 day delete rule on `synthetic/`                                      | Object gone within about 2 days                                                      |
| Lock         | A 1 day lock rule on `synthetic-lock/`, then try to delete and overwrite | Both refused; allowed after the period; record whether the rule can be removed early |

The lock check adds a lock rule only on the `synthetic-lock/` prefix,
with synthetic objects, which is the test the owner asked for and not a
lock on a retention tier.

### Results (2026-12-19)

**Passed.** With the right token in place, four of five runs passed
every step: 200,000 made-up rows and 5,000 notes dumped, encrypted with
a throwaway key, stored in R2 (4,912,914 bytes, size read back), a
second upload of the same name refused, the object read back and found
byte-identical, decrypted, restored into a second database, and the
fingerprint of the restored database equal to the source's
(`200000:533d574e5c2335e0debc1dd47ee55712:5000:3`: row count, checksum
of the rows, note count, constraint count).

| Run         | Result                                                                                                                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 50529583764 | Failed at the upload: R2 answered `400 Bad Request`. Nothing stored. Cause found by the next run.                                                                                                          |
| 50529797921 | Failed at the upload: `BACKUP_S3_ACCESS_KEY_ID` held a 12 character value, not an R2 Access Key ID (32). Named by the key shape check added in #570. Nothing stored.                                       |
| 50531106431 | Failed at the upload: `Access Denied`. The secrets held a token made with the form's defaults (all buckets, Object Read only). Nothing stored.                                                             |
| 50531901224 | Failed at the upload: `Access Denied`, same token. Nothing stored.                                                                                                                                         |
| 50532194329 | **Passed**, every step. The right token's values were entered at 19:51 UTC.                                                                                                                                |
| 50532204191 | Upload and refused second upload passed. **Failed at the read back**: R2 answered `400 Bad Request` to the download's first request. Started 5 seconds after the run above. Not explained, not seen again. |
| 50532548309 | **Passed**, every step.                                                                                                                                                                                    |
| 50532771002 | **Passed**, every step. Started together with the run below, to see whether two runs at once caused the failure. They did not.                                                                             |
| 50532773132 | **Passed**, every step.                                                                                                                                                                                    |

The four credential failures were setup mistakes, not faults in the
workflow, and in each the script stopped before storing anything. No
code was changed to get past them; #570 only made the first kind say
what is wrong, by length, without printing any part of a value.

**Open, for when this work resumes:**

- **The one read back failure.** A bare `400` on a download, once in
  five runs, with the same credentials that had just uploaded. The read
  back step previously omitted the uploader's region setting. The local
  synthetic workflow now sets the same region for the whole job. The
  cause remains unknown. Before authorizing production backups, repeat
  the authorized synthetic check and investigate any recurrence.
- **Lifecycle removal: not yet seen.** Five objects sit under
  `synthetic/`. The `synthetic-1d` rule should remove them within about
  two days. Confirm with a run of the workflow with `expect_gone` set
  to one of the keys above (that run stores one more object, removed
  the same way), or by looking at the bucket.
- **Multipart upload: not exercised.** The test file is under the
  8 MB at which the upload splits into parts; a production dump is
  larger.
- **Lock check: not run**, and no lock rule exists. Lock rules stay
  off until contractual and privacy requirements are verified.
- **The mistaken token** (`R2 Account Token`, all buckets, Object Read
  only) was deleted on 2026-12-19 at the owner's request. The account's
  only R2 token is `mantua-db-backup`.
- The real `age` key was not used; the restore of a real backup with
  the offline key is step 5 and needs the owner's authorization.

## What a restored database must honour

A backup is a copy of the past. Restoring one brings back data that was
deleted after it was taken. A restored database is not put into service
until both of these are done.

**Customer deletions.** Every erasure completed after the backup's
timestamp is applied again before the database serves a request. The
record of completed erasures (user id and time, no personal data) must
therefore survive the loss of the database: the deletion build (E-6,
not started) is required to write it outside the database as well.
Until that exists, the owner keeps a dated list of any deletion handled
by hand, and that list is replayed. A backup older than a completed
erasure is never restored for any purpose other than recovery or the
isolated restore check, and the check's copy is deleted the same day.

**Source retention.** If a source's stored data was purged under its
retention window or at a licence's end (D-191 item 7), the same purge is
run again on the restored database before use, from a dated purge record
kept in this repository. No window is set and no purge has been made as
of 2026-12-19. Once a window is set, no backup tier may be kept longer
than the shortest window that applies to data inside it, unless that
source's terms allow backup copies; that is what "retention clearance"
decides.

## Missed-backup alert (26 hours)

Raised by the application, not by GitHub Actions, so an Actions outage
or billing block cannot silence it.

- After the upload script has stored a backup and read its size back,
  the workflow posts a report to `/api/ops/backup-heartbeat` (cron
  secret). The application records it in `ops_heartbeats` (`db-backup`),
  the table the halt watchdog's dead-man's switch already uses.
- The existing alert evaluation, which runs on every live-sync tick from
  cron-job.org and behind the pager probe `/api/ops/alerts/probe`, raises
  the critical alert `db_backup_missed` when the last stored backup is
  more than 26 hours old, or none was ever recorded.
- **Owner's switch:** `DB_BACKUP_MONITOR=1` in Vercel. Unset, nothing is
  checked. Turn it on right after the first authorized backup has
  reported; turned on earlier it pages at once, because nothing has been
  recorded. Turn it off if the backup is turned off.

What it does not prove: that the stored object is still in the bucket
later, or that it restores. The monthly restore check covers that. It
also depends on Vercel, Neon and cron-job.org being up; if Neon cannot be
read, the alert fires rather than staying quiet.

## Limits

- GitHub Actions has been billing-blocked three times (2026-11-25,
  2026-11-29, 2026-12-19). A blocked run produces no backup and no
  failure of its own. The missed-backup alert below covers this.
- The workflow does not list the bucket, so it cannot report a missing day.
- The backup holds personal data. Its retention must follow the windows
  set under D-191 item 7.

## Turning it off

Set `DB_BACKUP` to 0 or delete it. Existing objects stay until their
lifecycle rule removes them.

## Deleted accounts and a restore

A restored backup brings back accounts deleted since it was taken. Before
opening the restored database to users:

1. From the current database, if it can still be read:
   `npx tsx server/src/scripts/account-deletions-replay.ts export > deletions.json`
2. Restore, and run the migrations.
3. On the restored database:
   `npx tsx server/src/scripts/account-deletions-replay.ts apply deletions.json`

The file holds random account ids and times, not names or addresses. Save a
copy on a schedule once real backups run, because a lost database cannot be
exported. If it lists account ids under `failed`, fix the cause and apply the same file again. A replay cannot find a waitlist email, or records under an outside wallet that the account's own trades and activity do not name (comments, and the IP address and browser type in the audit log), because nothing in the database ties them to the account once the login is gone.

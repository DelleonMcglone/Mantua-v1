# Independent encrypted database backup

D-191 item 4. Built 2026-12-19. **Off until the owner sets it up**: the
workflow does nothing while the repository variable `DB_BACKUP` is not 1.

Background and costs: `docs/strategy/data-model-ownership/recovery-and-backup.md`.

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
  on (held, see step 2d). Until then the upload token could do both.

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

Still the owner's: a copy off that machine (a password manager or
offline). **If every copy is lost, every backup is unreadable.**

### 2. Storage: Cloudflare R2 (owner's choice, 2026-12-19)

Backblaze B2 was chosen first; its sign-up refused the owner, so the
owner switched to R2. Nothing has been created in Cloudflare yet.

**Order matters.** Steps a to c are reversible. Step d (lock rules) is
held until the owner confirms retention clearance, below.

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

d. **Lock rules, held.** (bucket, Settings, Bucket lock rules, Add rule)

| Rule name      | Prefix     | Lock for |
| -------------- | ---------- | -------- |
| `lock-daily`   | `daily/`   | 7 days   |
| `lock-weekly`  | `weekly/`  | 35 days  |
| `lock-monthly` | `monthly/` | 400 days |

A locked object cannot be deleted or overwritten by anyone, the owner
included, until its period ends. Cloudflare's documentation says lock
rules take precedence over lifecycle rules (a lifecycle delete waits),
and that the longest of overlapping rules wins, so equal lock and
lifecycle periods are compatible. Without the lock, the token in step c
could delete or overwrite backups.

**Retention clearance (not given yet).** A locked copy holds every
source's stored data and users' personal data for up to 400 days, and it
cannot be removed early to honour a deletion obligation. D-191 item 7
sets retention per source only after contractual verification, and E-7
(Sportradar) is still open. Do not add the lock rules, and do not
authorize the first backup, until the owner has recorded which windows
are cleared. Shorter periods (for example daily only) are a valid
interim choice. Whether a lock rule can be shortened or removed once
objects are under it was not tested; treat it as irreversible.

#### Compatibility with the existing workflow (checked 2026-12-19, no code changed)

- The upload is `aws s3 cp --endpoint-url`, which R2 supports.
- Region: the workflow falls back to `auto` when the endpoint is not a
  Backblaze one. R2 expects `auto`. `BACKUP_S3_REGION` stays unset.
- The two checksum settings are already `when_required`.
- The object keys match the prefixes above.
- **One gap, with the lock rules on:** a second run on the same day
  tries to overwrite that day's object, R2 refuses, and the run fails.
  The scheduled run is once a day, so this only affects a manual rerun.
  A small workflow change (treat that refusal as "already stored") is
  proposed, not made.
- Not proven until the first authorized run: the upload itself, which
  for a file this size is a multipart upload.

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

| Kind     | Name                          | Value                                                                     |
| -------- | ----------------------------- | ------------------------------------------------------------------------- |
| Secret   | `BACKUP_DATABASE_URL`         | The `backup_reader` connection string                                     |
| Secret   | `BACKUP_S3_ACCESS_KEY_ID`     | The R2 token's Access Key ID                                              |
| Secret   | `BACKUP_S3_SECRET_ACCESS_KEY` | The R2 token's Secret Access Key                                          |
| Variable | `BACKUP_AGE_RECIPIENT`        | The `age1...` public key                                                  |
| Variable | `BACKUP_S3_ENDPOINT`          | `https://<account id>.r2.cloudflarestorage.com`                           |
| Variable | `BACKUP_S3_BUCKET`            | `mantua-db-backup`                                                        |
| Variable | `BACKUP_PG_VERSION`           | Only if the server is newer than 17                                       |
| Variable | `DB_BACKUP`                   | `0` now. `1` only after the owner authorizes the first backup and restore |

### 5. First run (needs the owner's authorization)

`DB_BACKUP` stays `0` until the configuration above is complete,
retention is cleared, and the owner authorizes the first backup and an
isolated restore. Then: set it to `1`, run `db-backup` by hand (the
summary shows the size, the SHA-256 and the object keys), and do the
restore check below, into a temporary Neon branch, before relying on it.

## Restore

On a machine that holds the private key, with the object downloaded from
the storage provider's console:

```bash
age --decrypt --identity mantua-backup.key mantua-2026-12-19.dump.age > mantua.dump
```

```bash
pg_restore --no-owner --no-acl --dbname "<connection string of an empty database>" mantua.dump
```

Restore into a new, empty Neon branch or project, never over `main`.
Then compare with production: row counts for `users`, `ledger_events`,
`forecasts`, `resolution_reviews`, `events`; the latest migration row;
64 triggers and 130 public tables (2026-12-19). Delete the plain
`mantua.dump` afterwards. After a real recovery, replay any user
erasures made since the backup (see the deletion design).

## Restore check (monthly, owner)

The private key is not in GitHub, so this is not automated. Once a month:
download the newest `daily/` object, restore it into a temporary Neon
branch as above, compare, delete the branch and the plain file.

## Limits

- **Open requirement: an independent alert on a missed backup.** A
  failed run is reported by GitHub's own failure email only, and a
  blocked run reports nothing. The alert must not depend on GitHub
  Actions. Not built; the switch to R2 does not change this.
- GitHub Actions has been billing-blocked three times (2026-11-25,
  2026-11-29, 2026-12-19). A blocked run produces no backup and no
  failure of its own. Check the run list weekly until an alert exists.
- The workflow does not list the bucket, so it cannot report a missing day.
- The backup holds personal data. Its retention must follow the windows
  set under D-191 item 7.

## Turning it off

Set `DB_BACKUP` to 0 or delete it. Existing objects stay until their
lifecycle rule removes them.

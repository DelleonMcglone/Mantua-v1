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
- **Deleting or overwriting a backup.** The credential can only write.

## Owner setup (once)

Only the database role (step 3) has been created, without a password.
The rest creates an account or a credential, so it is the owner's.

### 1. Encryption key

On the owner's machine (`brew install age`):

```bash
age-keygen -o mantua-backup.key
```

The file's `# public key: age1...` line is the recipient. Keep the file
in two places that are not GitHub, Vercel, Neon or the storage account
(for example a password manager and an offline copy). **If both copies
are lost, every backup is unreadable.**

### 2. Storage: Backblaze B2 (owner's choice, 2026-12-19)

A Backblaze account used for nothing else, with two-factor sign-in on.

- One **private** bucket, for example `mantua-db-backup`, with Object
  Lock enabled when it is created (it cannot be added later) and a
  default retention of 7 days, so no copy can be removed early by anyone.
- Lifecycle rules, by file name prefix:

  | Prefix     | Delete after |
  | ---------- | ------------ |
  | `daily/`   | 7 days       |
  | `weekly/`  | 35 days      |
  | `monthly/` | 400 days     |

- One application key limited to this bucket, with write access only
  (no read, no delete). If the first run's upload is refused for a
  missing capability, widen the key by that capability only; the content
  is encrypted either way and Object Lock still stops deletion.
- The bucket page shows its S3 endpoint, in the form
  `https://s3.<region>.backblazeb2.com`. That is `BACKUP_S3_ENDPOINT`;
  the workflow reads the region from it.

The exact console labels were not checked against Backblaze's current
pages; the settings above are what matters.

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

| Kind     | Name                          | Value                                                |
| -------- | ----------------------------- | ---------------------------------------------------- |
| Secret   | `BACKUP_DATABASE_URL`         | The `backup_reader` connection string                |
| Secret   | `BACKUP_S3_ACCESS_KEY_ID`     | The bucket key's id                                  |
| Secret   | `BACKUP_S3_SECRET_ACCESS_KEY` | The bucket key's secret                              |
| Variable | `BACKUP_AGE_RECIPIENT`        | The `age1...` public key                             |
| Variable | `BACKUP_S3_ENDPOINT`          | For example `https://s3.us-west-004.backblazeb2.com` |
| Variable | `BACKUP_S3_BUCKET`            | The bucket name                                      |
| Variable | `BACKUP_PG_VERSION`           | Only if the server is newer than 17                  |
| Variable | `DB_BACKUP`                   | `1` to turn it on                                    |

### 5. First run

Run `db-backup` by hand. The summary shows the size, the SHA-256 and the
object keys. Then do the restore check below once before relying on it.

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

- A failed run is reported by GitHub's own failure email only. There is
  no separate alert yet.
- GitHub Actions has been billing-blocked three times (2026-11-25,
  2026-11-29, 2026-12-19). A blocked run produces no backup and no
  failure of its own. Check the run list weekly until an alert exists.
- The workflow cannot list the bucket, so it cannot report a missing day.
- The backup holds personal data. Its retention must follow the windows
  set under D-191 item 7.

## Turning it off

Set `DB_BACKUP` to 0 or delete it. Existing objects stay until their
lifecycle rule removes them.

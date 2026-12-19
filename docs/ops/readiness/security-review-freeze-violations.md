# Review freeze: two violations and their security impact assessment

Recorded 2026-12-19. Supplemental evidence for the external security review; it goes to the reviewer with the archive and the baseline record (`security-review-baseline.md`).

**Status: both changes are freeze violations. The founder approved an exception for each on 2026-12-19 (D-193), limited strictly to the changes assessed here.** The exceptions do not change the baseline or the freeze checker, and they authorize no further change to a frozen path. The founder had decided earlier on 2026-12-19 to keep both on `main` subject to this assessment. Neither is in the archive. The baseline stays `e215542abefebf281a14728fc134fe86e6ae0e9d`; the archive was not rebuilt.

This assessment was made by the team's AI agent by reading the code and running the affected tests. It is internal and unreviewed. The reviewer is asked to check it.

## 1. What happened

The freeze on security-relevant paths began at the baseline commit. Two pull requests from other work streams then changed a frozen file each, without change control. `scripts/security/review-freeze-check.sh` found both. The checker and its path list are unchanged, and nothing was allowlisted: the check keeps reporting both.

|                     | PR #559                                                    | PR #564                                      |
| ------------------- | ---------------------------------------------------------- | -------------------------------------------- |
| Commit on `main`    | `a136ac6bcce23d6cc1aad7a453527e51c5bf6d70`                 | `108ec28e0738cb1b1fbfc1e03491d84744b76cac`   |
| Title               | missed-backup alert at 26 hours, raised by the application | EXP-042 harness and pinned data; nothing run |
| Frozen file changed | `server/src/env.ts`, +4 lines                              | `server/package.json`, +1 line               |
| Whole change        | 11 files, +396 −19                                         | 9 files, +2,173 −2                           |
| Assessed            | the whole pull request                                     | the whole pull request                       |

## 2. PR #559: the missed-backup alert

### What it adds

- A new route, `POST /api/ops/backup-heartbeat` (`server/src/routes/ops-backup-heartbeat.ts`), mounted in `server/src/app.ts`. The database backup workflow reports each stored or failed backup to it.
- A new alert, `db_backup_missed` (`server/src/lib/alerts.ts`): critical when no stored backup has been recorded for 26 hours.
- A read of that record in `server/src/routes/ops-metrics.ts`, only while the new setting is on.
- A new optional setting, `DB_BACKUP_MONITOR` (`server/src/env.ts`, the frozen file).
- Two steps in `.github/workflows/db-backup.yml` that send the report.
- Tests, and the backup runbook.

### Assessment

| Area                                       | Finding                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route authentication                       | Guarded by the existing `requireCronSecret` (`server/src/middleware/cron-auth.ts`, unchanged since the baseline): a bearer token compared in constant time; 401 on a wrong token; 503 when no secret is configured, so the route is closed, not open. No new credential and no new authentication code.                                                                                                 |
| What the route can do                      | One thing: write the row named `db-backup` in the existing `ops_heartbeats` table (migration 0089, before the baseline). The name is a constant, so the route cannot write the halt watchdog's row or any other. No money, market, wallet, settlement or user data is reachable from it.                                                                                                                |
| Heartbeat validation                       | The body is checked by a strict schema: `ok` boolean; at most 3 object names, each matching a fixed pattern; size a non-negative integer; a 64-character hex digest; a run label of at most 64 characters. Unknown fields are dropped before storing. A success must name its daily object and its size. A bad body gets a fixed 400 with no detail. The stored time is the server's, not the caller's. |
| Failure report                             | `ok: false` updates the last-run time and leaves the last-success time alone, so a failure report cannot make a backup look fresh, and cannot erase the last success.                                                                                                                                                                                                                                   |
| Alert handling                             | The alert is computed from the age of the last success. A failed read of the record counts as "never", so it raises the alert (fails toward alerting). Alert text is built from constants and one number; nothing from the request reaches it.                                                                                                                                                          |
| Operational metrics                        | `GET /api/ops/metrics` and the alert check were already guarded by the same secret. The change adds one database read to them, and only while `DB_BACKUP_MONITOR=1`. No new information is exposed to an unauthenticated caller.                                                                                                                                                                        |
| Environment configuration                  | `DB_BACKUP_MONITOR` is an optional `"0"`/`"1"` value. Unset means not checked: the read is not wired and the alert cannot fire. It is **not set in production** (checked by variable name, 2026-12-19). It does not alter any existing setting's parsing.                                                                                                                                               |
| Backup workflow permissions                | Unchanged: `permissions: contents: read`. The run condition is unchanged: it runs only when the repository variable `DB_BACKUP` is `1`; it is `0`. The two new steps receive `CRON_SECRET` as a step-level variable, not job-wide, and send it only to `https://mantua.ai` in a request header. The report holds object names, a size, a digest and a run number: nothing from inside a backup.         |
| Other request handling                     | The route sits behind the existing JSON body parser (default size limit), the IP rate limiter and the kill switch, like every other route.                                                                                                                                                                                                                                                              |
| Tests                                      | The new route tests, the alert tests, the backup plan tests and the metrics tests pass on `main` (48 of 48 with the two files below), as does the frozen-model check.                                                                                                                                                                                                                                   |
| Effect on the reviewed security properties | None found on settlement, seeding, the router, the override, wallet authorization or the contracts. With the setting unset and the backup off, the only live difference in production is one more authenticated route.                                                                                                                                                                                  |

### Residual risks

1. **The cron secret now covers one more thing.** `CRON_SECRET` is a single shared secret, held by the scheduler service and by GitHub Actions, and used by 8 workflows, this one included. Anyone holding it could post a false "stored" report and so silence the missed-backup alert. It gives no new power over money or markets. Separate secrets per caller would remove this; that is a design change, not made here.
2. **Kill switch interaction.** When the write kill switch is engaged, the route refuses the report (it is a POST). The backup itself would still be stored, but its job would end as failed, and after 26 hours the alert would fire although backups exist. This fails toward alerting, not toward silence.
3. **Turning the monitor on before the backup is running** raises a critical alert at once and keeps the alert check failing. The scheduler service has in the past disabled a job after repeated failures. A disabled alert check would stop every alert from being delivered, including the halt watchdog's. The switch order (backup first, monitor second) is in the runbook; it is not enforced in code.
4. **The route is not in the freeze list.** `server/src/routes` is not a frozen path, so a new authenticated write route could be added during the review without the checker noticing; only the `env.ts` line was caught. The reviewer is asked whether the list should cover `server/src/app.ts` and `server/src/routes`. The list is left as it is for now.
5. **Seen while reading, not part of this change:** in `db-backup.yml` the database address `BACKUP_DATABASE_URL` is set for the whole job, so it is in the environment of `npm ci`, which runs third-party install scripts. That predates the baseline and is in the archive. That secret is not set in the repository today.

**Conclusion: no unacceptable security risk found. No revert is prepared.**

## 3. PR #564: the research command

### What it adds

- One line in `server/package.json`: the script entry `playoff-division:study`, which runs `tsx src/scripts/playoff-division-study.ts`.
- The script, a library module and its test (`server/src/lib/season/playoff-division-study.ts`), two data files under `server/src/lib/season/fixtures`, and research documents.

### Assessment

| Question                            | Finding                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does it alter production execution? | No. Nothing in the application imports the new script or module; the only references are the script entry and the script itself. The server's `build` and `start` entries are unchanged. The module is compiled with the rest of the server but is not reachable from any route or job.                                                                                                             |
| Dependencies                        | None added, removed or changed. `package-lock.json` is identical to the baseline, as are the root and client `package.json` files.                                                                                                                                                                                                                                                                  |
| Build lifecycle                     | The entry's name has no `pre` or `post` twin and is not one of npm's lifecycle names, so `npm ci`, `npm install` and `npm run build` never run it. No workflow calls it.                                                                                                                                                                                                                            |
| Authorization and data access       | The script reads two committed files, checks their hashes, and writes one result file to a folder the person running it names. Neither it nor the modules it imports open the database, read `env.ts`, call an RPC or make a network request (checked by search of the script and its eight imported modules). It runs `git` with fixed arguments to read commit ids; no argument comes from input. |
| Frozen forecasting models           | Not edited. It imports `forecast/elo.ts` read-only; the frozen-model check passes.                                                                                                                                                                                                                                                                                                                  |
| Tests                               | The module's tests pass (in the 48 above).                                                                                                                                                                                                                                                                                                                                                          |

### Residual risks

1. **Any new entry in `server/package.json` is a place where a command could later be changed.** This one runs a local file; the reviewer can confirm it from the commit.
2. **The two data files** (1,328 games and 129 standings rows, public NFL results derived from nflverse) would fall under the archive's fixture exclusions if an archive were ever rebuilt from a later commit. They are not in the reviewed archive.
3. The script loads `.env` if present (`--env-file-if-exists`), like the other research scripts. It does not use any value from it.

**Conclusion: no security effect found. No revert is prepared.**

## 4. Settings confirmed, by name only

| Setting                | Where                      | State on 2026-12-19 |
| ---------------------- | -------------------------- | ------------------- |
| `DB_BACKUP`            | GitHub repository variable | `0`                 |
| `DB_BACKUP_MONITOR`    | production environment     | not set             |
| `VITE_GASLESS_ENABLED` | production environment     | not set             |
| `SEEDER_LIVE`          | production environment     | not set             |

The seeder wallet holds 0 USDC.

## 5. Asked of the reviewer

1. Confirm or correct this assessment for both commits.
2. Say whether the new route, the shared cron secret, or the alert check's behaviour under a standing critical alert changes any conclusion about the in-scope code.
3. Say whether the freeze list should be widened (item 4 above).

## 6. Change control from here

- Any further change to a frozen path needs the founder's explicit change-control approval **before** it merges, and a row in the baseline record's table.
- The freeze check is run before a pull request that touches `server/`, `contracts/` or a package file is merged: `scripts/security/review-freeze-check.sh e215542abefebf281a14728fc134fe86e6ae0e9d <branch>`.
- The founder recorded the exception for both on 2026-12-19 (D-193). The freeze check still reports both, by design: nothing was allowlisted.

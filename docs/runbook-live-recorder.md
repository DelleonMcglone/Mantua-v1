# Runbook — keeping the live forecast recorder on time

The live forecast recorder is `.github/workflows/calibration-live.yml`. It
writes the prospective record of the frozen models (Tasks 006, 007, 010)
at two decision times:

- **kickoff − 24 h**, the `report` window, open for 24 h;
- **kickoff − 1 h**, the `inactives` window, open for 1 h.

A forecast counts only if it is recorded inside its window, before
kickoff.

## Why it was late

GitHub throttles scheduled workflows on this repo. On 2026-11-20 the
hourly `schedule:` fired 3 times, at 01:45Z, 09:56Z and 18:33Z, against
24 configured
(`docs/benchmarks/gate-011-2026-11-21/live-cadence.json`). At that rate
most kickoff − 1 h windows get no run, and kickoff − 24 h forecasts are
recorded hours late. `live-sync` had the same problem: GitHub's schedule
gaps were 98–398 minutes. It was fixed by having cron-job.org hit it
instead.

## How it runs now

1. **Trigger.** cron-job.org calls the workflow's dispatch API at :55
   every hour (owner setup below). The GitHub `schedule:` (also :55) stays
   as a fallback only.
2. **First pass.** Each run captures the market, then records whatever
   is due, exactly as before.
3. **Wait.** The run then reads the schedule
   (`npm run calibration:next-decision`) and sleeps until each decision
   time in its next `wait_minutes` (default 40). At each one it captures
   the market (`odds:incremental`) and runs `calibration:record-live`.
   The forecast and its decision-time market land about two minutes after
   the window opens. Task 010 run-log rows (`shadow_runs`) are written by
   the same recorder call.
4. **Score.** It records outcomes and scores.

A run at :55 with a 40-minute wait covers decision times from :55 to :35.
NFL kickoffs fall on minutes :00 to :30, so this covers every −1 h and
−24 h decision time. A decision time from :35 to :55 (none on the 2026
schedule) is recorded by the next run's first pass. That is at most 20
minutes late and still at least 40 minutes before kickoff.

**Cost:** each run is about 3 billed Actions minutes. On top of that come the
sleeps (about 5–35 minutes for each decision time, roughly 12–16 a week)
and one Odds API credit per decision time.

**Unchanged:** the windows in `server/src/lib/calibration/live.ts` and
every frozen file hashed by `lib/vault/freeze.ts`. "Kickoff − 1 h" still
means any time in [kickoff − 1 h, kickoff). Forecasts now simply land near
the start of that window, and every row already carries
`inputs.nominalDecisionAt`. The pre-registered Task 007/010 plans are
untouched.

**Duplicates:** if cron-job.org and GitHub's schedule both fire, the
store ignores the second recording. The only cost is a few minutes and
one Odds API credit.

## Owner setup (once, about 10 minutes)

Only the owner can do this. Never paste the token into a chat, an issue
or the repo.

### 1. Create a fine-grained GitHub token

1. On GitHub, go to Settings → Developer settings → Personal access
   tokens → Fine-grained tokens → Generate new token.
2. Fill in:
   - **Name:** `cron-job.org calibration-live dispatch`
   - **Resource owner:** `DelleonMcglone`
   - **Expiration:** the longest allowed. Add a calendar reminder to
     rotate it before it expires.
   - **Repository access:** Only select repositories → `Mantua-v1`
   - **Permissions → Repository → Actions:** Read and write. Metadata:
     read is added automatically. Nothing else.
3. Generate the token and copy it. You need it only for step 2.

### 2. Create the cron-job.org job

In cron-job.org's console, create a job (the same account as the
`live-sync` job):

| Field                     | Value                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| Title                     | `Mantua calibration-live dispatch`                                                                        |
| URL                       | `https://api.github.com/repos/DelleonMcglone/Mantua-v1/actions/workflows/calibration-live.yml/dispatches` |
| Schedule                  | Custom: every hour, at minute **55** (crontab `55 * * * *`)                                               |
| Request method (Advanced) | `POST`                                                                                                    |
| Headers                   | `Authorization: Bearer <the token>`                                                                       |
|                           | `Accept: application/vnd.github+json`                                                                     |
|                           | `X-GitHub-Api-Version: 2022-11-28`                                                                        |
|                           | `Content-Type: application/json`                                                                          |
| Request body              | `{"ref":"main","inputs":{"wait_minutes":"40"}}`                                                           |
| Notifications             | On failure; on being disabled                                                                             |

Save it with the job **enabled**. A success is HTTP **204 No Content**.

### 3. Test it

Click "Test run" in cron-job.org and expect 204. Then:

```bash
gh run list --workflow calibration-live.yml --event workflow_dispatch --limit 3
```

You should see a new run created at the time of the test.

### If it breaks

- **401 or 403:** the token expired or lacks Actions: write. Make a new
  one and paste it into the job's header.
- **404:** the URL is wrong, or the workflow file was renamed.
- **The job disabled itself** after repeated failures (cron-job.org does
  this): fix the cause, then turn the job back on with the Edit toggle.

## Check a window

1. Find the run that covered the window:

   ```bash
   gh run list --workflow calibration-live.yml --limit 30 --json databaseId,event,createdAt,conclusion
   ```

2. Check its log:

   ```bash
   gh run view <id> --log | grep -E "Next decision time|due \(game, decision\)|recorded "
   ```

   Expect lines like `Next decision time 2026-11-22T17:00:00.000Z:
sleeping …s`, then `N due (game, decision) pairs` and `recorded N`.

3. For the database side, use the read-only `gate-audit` workflow. It
   reports `live_model_forecasts` rows per (model, version, decision)
   with first and last `recorded_at`, and the `shadow_runs` count. Never connect to production by hand.

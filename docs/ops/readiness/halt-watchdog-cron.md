# Halt watchdog schedule (cron-job.org)

The halt watchdog pauses, through the operator, every registered and unpaused pool whose game is final, cancelled or postponed (review F-8). It runs:

- inside **live-sync** (cron-job.org job 8499434, every 5 minutes), after the feed ingest and the keeper;
- on its **own route**, `GET /api/cron/halt-watchdog`, so a live-sync tick that times out or fails early does not skip it;
- from a **Vercel cron** once a day (12:20 UTC, `vercel.json`), as a backstop only.

This page sets up the own-route schedule: an owner action on the free cron-job.org account already in use. **Status: set up 2026-12-19 (02:23 UTC)** as cron-job.org job 9114152, `mantua halt-watchdog`, cloned from the live-sync job. Its schedule is minutes 2, 7, 12 … 57 of every hour (the console refused `2-59/5`, so the minutes are listed), with a 30 s timeout, saved responses, and the failure, recovery and auto-disable emails on. The first scheduled run (02:27 UTC) answered 200 `{"ok":true,"alerts":0,"result":"disabled (no operator signer…)"}`, the expected answer before activation. Failure-mail drill (§4 step 3) run 2026-12-19: with the URL set to `…/halt-watchdog-nonexistent`, the 02:37 and 02:42 UTC runs failed with 404; with the URL restored, the 02:47 UTC run answered 200. The job history shows this; whether the two emails (failure, then recovery) reached the owner's inbox is for the owner to confirm. Still open: step 2 (the heartbeat check means nothing until the operator signer is configured) and step 4 (the paging drill, after activation).

## 1. The job

Clone the live-sync job, so the saved `Authorization` header (the cron secret) comes with it and nobody retypes the secret. In cron-job.org → Cronjobs → the live-sync job → **⋯ → Clone**, then edit the copy:

| Setting                                              | Value                                                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Title                                                | `mantua halt-watchdog`                                                                                                          |
| URL                                                  | `https://mantua.ai/api/cron/halt-watchdog`                                                                                      |
| Request method                                       | `GET`                                                                                                                           |
| Schedule                                             | every 5 minutes (custom: minutes `*/5`, offset if offered: start at minute 2 so it falls between live-sync ticks)               |
| Timeout                                              | the maximum the plan allows (30 s on the free plan). A normal run reads a few rows and the chain and finishes in a few seconds. |
| Headers → `Authorization`                            | `Bearer <CRON_SECRET>`, carried over from the clone. Check that it is there; do not paste it anywhere else.                     |
| Treat redirects with HTTP 3xx as success             | off                                                                                                                             |
| Notifications → **execution fails**                  | on (email to the owner)                                                                                                         |
| Notifications → **execution succeeds after failing** | on                                                                                                                              |
| Notifications → **job disabled automatically**       | on. cron-job.org disables a job after repeated failures; that has happened before (job 8499434).                                |
| Save responses                                       | on, so the last answer can be read in the job history                                                                           |
| Enabled                                              | on                                                                                                                              |

### Authentication

- The route requires `Authorization: Bearer <CRON_SECRET>`, the same secret as live-sync (rotated 2026-09-23, stored in Vercel and in the cron-job.org header). Without it the route answers 401.
- The secret is not in the repository and is never sent in a URL. If it is rotated, update every cron-job.org job that carries it, then check one run of each.

## 2. What the answers mean

| Status | Body                                             | Meaning                                                                                | Action                                                                            |
| ------ | ------------------------------------------------ | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 200    | `{"ok":true,"alerts":0,"result":{…}}`            | the watchdog ran; `result.paused` lists pools it paused this run                       | none                                                                              |
| 200    | `{"ok":true,"alerts":0,"result":"disabled (…)"}` | it could not act: no deployment, no operator signer, or the signer is not the operator | before activation: expected. After `SEEDER_LIVE=1`: it pages (below)              |
| 500    | `{"ok":false,"alerts":N,…}`                      | it raised N alerts: a finished pool is still tradeable, or a read or pause failed      | follow the alert's runbook: pause the pool by hand if needed, then fix the signer |
| 500    | `{"ok":false,"error":"…"}`                       | the route itself failed                                                                | read the error and the Vercel logs                                                |
| 401    |                                                  | wrong or missing secret                                                                | fix the header                                                                    |

cron-job.org treats any non-2xx answer as a failure, so every 500 above also sends the owner its failure email. That channel does not depend on Mantua's own logs or database.

## 3. Missed runs (dead-man's switch)

Each run records a heartbeat in `ops_heartbeats` (migration 0089), whether it came from this route or from live-sync. Only a real run with no alert counts as a success. A "disabled" answer, a failed run, or no run at all does not move it.

`GET /api/ops/alerts` (and every live-sync tick) evaluates **`halt_watchdog_stale`**:

| Situation                                                 | Before funded markets (`SEEDER_LIVE` unset) | After (`SEEDER_LIVE=1`) |
| --------------------------------------------------------- | ------------------------------------------- | ----------------------- |
| last success within 15 minutes                            | quiet                                       | quiet                   |
| last success more than 15 minutes ago (three missed runs) | **warn**                                    | **critical**            |
| no success ever recorded                                  | quiet (expected: no operator signer yet)    | **critical**            |

A critical alert turns `GET /api/ops/alerts/probe` into a 503. The uptime monitor polling that probe (Better Stack, `docs/ops/monitoring.md` R-010) then pages. So a missed run reaches the owner without any log being read. A stopped live-sync job also stops its own heartbeats, so either schedule alone keeps the switch quiet, and only both failing pages.

## 4. Verifying the setup

Do these once, after creating the job, and again after any change to the secret or the job.

1. **Run it now.** In cron-job.org, open the job and use **Test run** (or wait for the next tick). The history shows 200 and a body with `"ok":true`.
2. **The heartbeat moved.** With the cron secret, from your own Terminal:

   ```bash
   curl -sS https://mantua.ai/api/ops/alerts -H "authorization: Bearer $CRON_SECRET" | python3 -m json.tool | grep -A3 halt_watchdog
   ```

   There is no `halt_watchdog_stale` entry. (Before activation with no signer, the run is "disabled", so the check is only meaningful once the operator signer is configured.)

3. **Failure mail works.** Temporarily change the job's URL to `https://mantua.ai/api/cron/halt-watchdog-nonexistent`, run it, and confirm the failure email arrives. Put the URL back and run again: the "succeeds after failing" email arrives.
4. **The page works (after activation).** Disable the job _and_ the live-sync job for 20 minutes in a quiet window (no game in play): `halt_watchdog_stale` appears as critical in `/api/ops/alerts`, the probe answers 503, and the uptime monitor pages. Re-enable both, run each once, and check the alert clears. Do not do this while any game is live.
5. Record the date and result in the activation checklist (section A, "Halt watchdog cadence").

## 5. Limits

- cron-job.org is a free service without a delivery guarantee. The dead-man's switch is what makes its silence visible.
- The switch reads the database. If the database is down, `/api/ops/alerts` already raises `database_down`.
- Until the v3 stack with on-chain finality (F-8) is deployed, the watchdog is the only halt for a finished game whose keeper write is reversed: the window is up to 5 minutes.

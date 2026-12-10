# Task 098 — P0.2 collection check: production flag and live-sync cron

Owner, 2026-11-05: verify that shadow Elo collection (roadmap P0.2) is
actually running in production, and complete the full-text Polymarket
Terms reading that PR #194 (Task 097) could only draft from excerpts.
Planned to run on the owner's machine because the cloud environment can
reach none of Vercel, cron-job.org or polymarket.com and holds no tokens
for them.

## Task description

Three live checks, each recorded with evidence in
`docs/audits/2026-11-05-p02-collection-check.md`:

1. **Vercel production flag.** On project `test-mantua` (team
   `dbmcglone-4636s-projects`), is `TEAM_STRENGTH_MODEL_ENABLED` present
   on the production target and equal to `"1"`? Is `CRON_SECRET` present
   (yes / no only)? Which commit does the current production deployment
   serve, and how old is it next to `origin/main`? If the flag is missing
   or not `"1"`: tell the owner, and only with their go-ahead add it and
   redeploy, then confirm `/api/status` returns 200.
2. **cron-job.org hourly tick.** Find the job(s) whose URL contains
   `/api/cron/live-sync` on `www.mantua.ai`; report enabled flag, schedule
   (expected hourly at :00–:04 UTC) and the last ten executions
   (timestamp, HTTP status, duration). Report only; never run, edit or
   create a job.
3. **Polymarket Terms full text.** Fetch https://polymarket.com/tos and
   any linked API / data terms in full; on branch
   `097-polymarket-terms-reading` replace the excerpt-based DRAFT with a
   full-text reading (verbatim, section-numbered clauses; clause-by-clause
   answer to D-139's question; draft position; "could not verify" list);
   keep it DRAFT; push so PR #194 updates; do not merge.

Then record the findings (this task document and the audit), commit on
branch `098-p02-collection-check`, open a non-draft pull request to
`main`.

## Success criteria

- [x] Check 1 reported as VERIFIED with the flag's presence (Production,
      created 2026-11-03T19:35:42Z, a sensitive variable whose value no
      API returns; value `"1"` shown at runtime by the first shadow row after the
      02:00 UTC tick, audit § 8.4),
      `CRON_SECRET` presence, the production deployment SHA (`73b45b4`,
      zero commits behind `origin/main`) and `/api/status` 200.
- [x] Check 2 reported as VERIFIED from the app's side: the production
      request log shows cron-job.org calling `/api/cron/live-sync` every
      five minutes, twelve executions tabled with timestamp, HTTP 200 and
      app-side response time, the :00 call inside the hourly window. - [ ] The cron-job.org-side record (job id, enabled flag, schedule
      setting, its own history) still needs the owner's key or sign-in
      (audit § 4, "Still to do").
- [x] Check 3: PR #194 updated with a full-text reading (`a3fa794`), still
      DRAFT, not merged.
- [x] Every check that could not run is recorded as BLOCKED with the
      exact denial observed, what was (not) changed, and the commands a
      re-run on the owner's machine needs.
- [x] No token, key, secret or RPC URL printed anywhere; env vars reported
      as set / unset only.
- [x] Audit and task document committed on `098-p02-collection-check` and
      a non-draft pull request opened to `main`.

On 2026-11-05 two cloud sessions ran first and recorded every check as
BLOCKED (audit § 2 and § 7: the cloud environment's network policy denied
every host involved and it held no Vercel login or cron-job.org key). The
third attempt, the same night in the Claude desktop app on the owner's
machine, finished checks 1 and 3 and the app-side half of check 2 (audit
§ 8). No production change was made at any point.

## Failure conditions

- Printing a token, key, secret or RPC URL — none printed.
- Changing contracts, hooks or server code — none changed.
- Calling any `/api/cron/*` route or any writing endpoint on the app —
  none called (every app host was unreachable in any case).
- Any production change without the owner's go-ahead — none made.
- Running, editing or creating a cron-job.org job — none.
- Merging PR #194 — not merged, not touched.
- Standing in for a blocked check with assumed or fabricated results —
  none; every blocked check is marked BLOCKED.

## Edge cases considered

- The flag may be set on a non-production target only (preview /
  development). The re-run must list the production target explicitly.
- Several cron-job.org jobs may hit the same URL (a 5-minute live tick
  and an hourly one). Report each separately.
- A production deployment older than `origin/main` would mean the
  shadow-Elo code (Task 087, merged 2026-11-03) might not be deployed at
  all; the SHA comparison is what catches that.
- The Terms may link separate API or data terms that bind the Gamma /
  CLOB endpoints more tightly than the general Terms; the reading must
  cover those too.

## Out of scope

- Changing the shadow-Elo code, the live-sync route or the cron gate.
- Deciding D-139; the reading stays a DRAFT for the owner's sign-off.
- Starting the Polymarket proof of concept (P1.2).
- Database queries against `shadow_elo` rows (no `DATABASE_URL` here;
  covered by the 2026-11-04 readiness assessment's re-run list).

## Implementation checklist

- [x] Probe reachability of every host involved and record the proxy's
      denial entries.
- [x] Confirm `.vercel` is gitignored (`.gitignore:87`) before any
      `vercel link`.
- [x] Check 1 (`vercel whoami` / `link` / `env ls` / `ls --prod` /
      `inspect`, plus two read-only API calls) — done on the owner's
      machine, audit § 8.1.
- [x] Check 2 — app-side evidence from the production request log
      (audit § 8.2); `GET /jobs` and `GET /jobs/{id}/history` still need
      the owner's key.
- [x] Check 3 (full-text Terms reading on `097-…`) — done, `a3fa794`
      pushed, PR #194 updated.
- [x] Write `docs/audits/2026-11-05-p02-collection-check.md`.
- [x] Write this task document.
- [x] `npx prettier --write` both files; commit; push; open the pull
      request.

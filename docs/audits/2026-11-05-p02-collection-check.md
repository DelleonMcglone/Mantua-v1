# P0.2 collection check — production flag and live-sync cron

**Date:** 2026-11-05 (UTC)
**Scope:** roadmap P0.2 (shadow Elo collection). Three live checks: the
`TEAM_STRENGTH_MODEL_ENABLED` flag on the Vercel production target, the
cron-job.org hourly live-sync job, and a full-text reading of the
Polymarket Terms of Use for decision D-139.
**Base:** `main` at `73b45b4` (Task 096 merge, 2026-11-05).
**Author:** Claude Code session, for the owner's review.
**Status vocabulary:** VERIFIED / DISCREPANCY / BLOCKED.

---

## 1. Top-line summary

| Check                                                                | Status      | Changed anything?                                   |
| -------------------------------------------------------------------- | ----------- | --------------------------------------------------- |
| 1. Vercel production: `TEAM_STRENGTH_MODEL_ENABLED` = "1"?           | **BLOCKED** | No. Nothing linked, added, redeployed or committed. |
| 2. cron-job.org: hourly `/api/cron/live-sync` job enabled and green? | **BLOCKED** | No. No job run, edited or created.                  |
| 3. Polymarket Terms of Use: full-text reading for D-139              | **BLOCKED** | No. PR #194 and branch `097-…` untouched.           |

All three checks were planned to run on the owner's machine, because the
cloud environment cannot reach Vercel, cron-job.org or polymarket.com and
holds no tokens for them. The session that picked the task up ran in the
cloud environment, not on the owner's machine, and every live step was
denied there. This document records that outcome and what a re-run on the
owner's machine needs. **Nothing was changed anywhere** other than the
two files in this pull request.

---

## 2. Environment evidence

| Capability                                               | Available? | Evidence (2026-11-05, ~00:45 UTC)                                                                                                                              |
| -------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository at `main`                                     | Yes        | `git fetch origin main` → `73b45b4`; working tree clean.                                                                                                       |
| Container env `CRONJOB_API_KEY`, `VERCEL_TOKEN`          | **unset**  | `env \| grep` returned neither (only session and proxy variables). `TEAM_STRENGTH_MODEL_ENABLED` also unset in the container, which says nothing about Vercel. |
| `vercel` CLI                                             | **absent** | `which vercel` → none. Not installed, because the API host it needs is denied (next row), so `vercel whoami` / `link` / `env ls` could not have run.           |
| `api.vercel.com:443`                                     | **No**     | `curl https://api.vercel.com/` → HTTP `000`; agent-proxy status: `connect_rejected … gateway answered 403 to CONNECT (policy denial or upstream failure)`.     |
| `api.cron-job.org:443`, `console.cron-job.org:443`       | **No**     | Same `connect_rejected … 403` entries in the proxy's `recentRelayFailures`.                                                                                    |
| `polymarket.com:443`, `docs.polymarket.com:443`          | **No**     | Same denial. The session's web-fetch route failed separately with `getaddrinfo ENOTFOUND polymarket.com`, so neither route reaches the host.                   |
| `web.archive.org` mirror of the Terms                    | **No**     | HTTP `000` (denied).                                                                                                                                           |
| `www.mantua.ai/api/status` (the post-redeploy 200 check) | **No**     | HTTP `000` (denied), so even a redeploy done elsewhere could not have been confirmed from here.                                                                |
| Remote Control folder on the owner's machine             | **None**   | The session's computer-folder listing was empty, so the work could not be re-homed to the owner's machine from inside the session.                             |
| GitHub (fetch, push, pull requests)                      | Yes        | Used for this pull request only.                                                                                                                               |

The environment's network policy denied `api.vercel.com`, `api.cron-job.org`,
`console.cron-job.org`, `polymarket.com`, `docs.polymarket.com`,
`web.archive.org` and `www.mantua.ai`. Network access is changed in the
environment's settings (cloud environment menu → Edit → Network access,
hosts added under Allowed domains). Steps:
https://code.claude.com/docs/en/cloud-environments#network-access. Even
with those hosts allowed, checks 1 and 2 still need the owner's Vercel
login and a cron-job.org API key, which the cloud environment does not
hold, so the owner's machine remains the right place for them.

---

## 3. Check 1 — Vercel production flag: **BLOCKED**

**Question.** Is `TEAM_STRENGTH_MODEL_ENABLED` present on the production
target of project `test-mantua` (team `dbmcglone-4636s-projects`) and
equal to `"1"`? Is `CRON_SECRET` present? What commit does the current
production deployment serve, and how old is it next to `origin/main`?

**Why it matters (VERIFIED by reading `main`).** `server/src/env.ts:17`
declares the flag as optional `"0" | "1"`.
`server/src/routes/cron-live-sync.ts:116` writes shadow rows only when
`env.TEAM_STRENGTH_MODEL_ENABLED === "1"`, the data is not delayed and the
league is NFL; `cron-live-sync.ts:62-75` lets only the hourly tick reach
Postgres outside a game window. So with the flag unset or `"0"`, the
hourly tick runs and writes nothing to the shadow ledger, silently.

**Result.** None of `vercel whoami`, `vercel link`, `vercel env ls
production`, `vercel ls --prod` or `vercel inspect` could run (§2). The
flag's presence, its value, `CRON_SECRET`'s presence, and the production
deployment's SHA and age are all **unknown** from this session. The
earlier assessment (`2026-11-04-p0-readiness-assessment.md`, §3) reached
the same BLOCKED state for the same reason; the only written record of the
flag is still the operating note in `docs/tasks/087-shadow-elo.md`
("Flag set in Vercel production after merge"), which is an instruction,
not evidence it was done.

**Changed.** Nothing. No `vercel env add`, no `vercel redeploy`, no
`.vercel/` directory created. (`.gitignore:87` already lists `.vercel`, so
a later `vercel link` on the owner's machine is safe to commit around.)

**Re-run on the owner's machine** (read-only until the last step):

```bash
vercel whoami
```

```bash
vercel link --yes --scope dbmcglone-4636s-projects --project test-mantua
```

```bash
vercel env ls production --scope dbmcglone-4636s-projects
```

```bash
vercel ls test-mantua --scope dbmcglone-4636s-projects --prod
```

Only if the flag is missing or not `"1"`, and only with the owner's
go-ahead: `vercel env add TEAM_STRENGTH_MODEL_ENABLED production` with
value `1`, then `vercel redeploy <current production url>`, then confirm
`https://www.mantua.ai/api/status` returns 200.

---

## 4. Check 2 — cron-job.org hourly live-sync job: **BLOCKED**

**Question.** Is there an enabled cron-job.org job whose URL contains
`/api/cron/live-sync` on `www.mantua.ai`, scheduled hourly at :00–:04
UTC, and what were its last ten executions (timestamp, HTTP status,
duration)?

**Why it matters (VERIFIED by reading `main`).** The in-repo GitHub
workflow is no longer the trigger: `.github/workflows/live-sync.yml:1-15`
records that GitHub's scheduler fired at 98–398 minute gaps against a
5-minute schedule and that cron-job.org is now the primary trigger. The
shadow ledger therefore depends on an external job the repository cannot
observe. If that job is disabled or failing, no `t24` / `t1` shadow rows
are written and the 120-game promotion gate never fills.

**Result.** `CRONJOB_API_KEY` was unset, and both `api.cron-job.org` and
`console.cron-job.org` were denied by the network policy (§2), so neither
`GET /jobs` nor `GET /jobs/{jobId}/history` could be issued. The job's
existence, enabled flag, schedule and execution history are **unknown**
from this session. The only indirect evidence that the endpoint and
`CRON_SECRET` work is the one already recorded on 2026-11-04 (the
scheduled `combos` workflow succeeding against the same host); it says
nothing about the hourly live-sync job.

**Changed.** Nothing. No job run, edited or created.

**Re-run on the owner's machine**, with the key exported in the shell and
never pasted into chat:

```bash
curl -sS -H "Authorization: Bearer $CRONJOB_API_KEY" https://api.cron-job.org/jobs
```

```bash
curl -sS -H "Authorization: Bearer $CRONJOB_API_KEY" https://api.cron-job.org/jobs/<jobId>/history
```

Report the enabled flag, the schedule and the last ten executions. If the
owner prefers, the dashboard at https://console.cron-job.org/dashboard
shows the same three things.

---

## 5. Check 3 — Polymarket Terms of Use full text (D-139): **BLOCKED**

**Question.** Replace the excerpt-based DRAFT reading in PR #194
(`docs/audits/2026-11-05-polymarket-terms-reading.md`, branch
`097-polymarket-terms-reading`, head `2747e56`) with one built from the
full text of https://polymarket.com/tos and any linked API or data terms.

**Result.** `polymarket.com`, `docs.polymarket.com` and the web-archive
mirror were all denied (§2), on both the container's proxy and the
session's separate web-fetch route. No full text was obtained, so the
excerpt-based draft could not be replaced and was **not touched**: PR
#194 stays as it was, still marked DRAFT, with its own "could not verify"
list naming the four clauses that need the full text (the "Data" and
"Interface" / "Features" definitions, the complete "Capital Market Client"
definition, the scope of "personal" in the licence grant, and any proviso
near it). Rewriting the reading from search-engine snippets again would
have reproduced the draft that already exists, not improved it.

**Changed.** Nothing on `097-polymarket-terms-reading`; D-139 in
`docs/decisions/v2-open-decisions.md` unchanged.

**Re-run on the owner's machine:** fetch the Terms (and the API / data
terms it links) in full, check out `097-polymarket-terms-reading`, and
rebuild the reading with verbatim, section-numbered quotations, the
clause-by-clause answer to D-139's question, a position (permitted / not
permitted / needs counsel) and a "could not verify" list; keep it DRAFT;
`npx prettier --write` the Markdown; push to the same branch so PR #194
updates. Do not merge.

---

## 6. What this means for P0.2

Collection is **still unverified** on all three fronts, and it has now
been unverifiable from two cloud sessions in a row for the same reason.
The owner's machine (or a cloud environment with the seven hosts above
allowed plus a Vercel login and a cron-job.org key) is the only place
these checks can finish. Until then, the shadow ledger's state should be
treated as unknown, not as collecting.

Nothing in this document was deployed, enabled, triggered, linked or
written beyond the two files in this pull request.

---

## 7. Second attempt, 2026-11-05 ~00:58 UTC: same result, one new fact

A second cloud session picked the task up after this pull request was
opened and re-ran §2 before touching anything. Every outcome was the
same: all three checks **BLOCKED**, nothing changed.

| Probe                                                                           | Result                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CRONJOB_API_KEY`, `VERCEL_TOKEN`, `TEAM_STRENGTH_MODEL_ENABLED`, `CRON_SECRET` | all **unset** in the container                                                                                                                                                                                                        |
| `vercel` CLI                                                                    | absent; not installed because `api.vercel.com` is denied                                                                                                                                                                              |
| `api.vercel.com`, `api.cron-job.org`, `polymarket.com`, `www.mantua.ai`         | HTTP `000`; proxy log `connect_rejected … gateway answered 403 to CONNECT` at 00:58:26–00:58:27 UTC                                                                                                                                   |
| `web.archive.org`, `docs.polymarket.com`, `r.jina.ai` (text mirror)             | HTTP `000`, same denial                                                                                                                                                                                                               |
| Separate web-fetch route to `polymarket.com/tos`                                | `getaddrinfo ENOTFOUND polymarket.com`                                                                                                                                                                                                |
| Remote Control folders                                                          | **New.** The owner's machine (`Delleons-MacBook-Air`) now lists `Mantua-v1` among its Remote Control folders, but reports it as `not_available` to cloud sessions, so the session still could not attach to it. See the remedy below. |

**What the new fact means.** The first session saw an empty folder list;
this one saw the folder present but not offered. Two usual causes are
documented: the folder sits inside a hidden directory under the home
directory or `~/Library`, or the Claude desktop app on that machine needs
updating before it serves folders to cloud sessions. Either way the
shortest path to finishing checks 1–3 is unchanged: run them in a session
on the owner's machine (Claude desktop app, or `claude remote-control` in
the `Mantua-v1` folder), where the Vercel login, a cron-job.org key and
`polymarket.com` are all reachable, following §3–§5 of this document.

**Changed by the second session.** This section only. No `vercel`
command, no cron-job.org request, no fetch of the Terms, no touch of
PR #194, no production change, no secret printed.

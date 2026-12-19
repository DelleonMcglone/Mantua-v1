# Open-source integration plan: Phase 0 audit

**Date:** 2026-12-18
**Plan:** Mantua.AI Open Source Infrastructure Integration Plan (2026-12-17), Phase 0
**Scope:** read-only. Nothing was installed, cloned, executed, deployed or switched. No production setting, deployment hold or kill switch was touched.

This report covers the Phase 0 deliverables: the audit of existing infrastructure, the repository decision register, the source-rights matrix, proposed architecture changes and a staged plan. Every claim is tagged:

- **[V]** verified here: read in this repository at `origin/main` 528ec538, through the GitHub API, on PyPI, or on the source's own terms page on 2026-12-18.
- **[A]** assumption, or a summary that was not checked word for word.
- **[B]** unresolved blocker.

No package was executed or security-audited. "No advisories" means only that the GitHub Advisory Database lists none for that PyPI package. It is not a code review.

---

## 1. Existing infrastructure: what the plan would duplicate

| Plan capability | Already in Mantua | Where | Status |
|---|---|---|---|
| Rights enforcement, deny by default | Data-source registry with `assertUse` (throws for unknown ids, non-approved status or an unlisted use) and `assertProfile` (dry-run gate) | `server/src/lib/data-sources/registry.ts` | [V] |
| Rights checks at ingest and settlement | `guardSourceUse` in schedule ingest, sports ingest and settlement (`cron-resolution.ts`); refuses when `DATA_USE_ENFORCE=1`, which is live in production (memory, 2026-12-16) | `lib/data-sources/use-check.ts` | [V] code / [A] prod flag |
| Historical warehouse with provenance | `history-ingest` with per-row content hashes, revision counting, `assertUse(... "ingest_store")` before fetch. Sources: nflverse, SportsDataverse (NBA, NCAAM, WNBA, NCAAW, NHL, CFB), openfootball, Retrosheet | `server/src/scripts/history-ingest.ts`, `lib/historical/*` | [V] |
| NBA/WNBA team box scores | SportsDataverse hoopR/wehoop (CC BY 4.0, ESPN upstream), approved for store and training | registry `sdv-hoopr-nba`, `sdv-wehoop-wnba` | [V] |
| NHL box, shots, play-by-play 2010+ | SportsDataverse fastRhockey (NHL API upstream), approved by the owner under OD-10 knowing the NHL.com terms risk | registry `sdv-fastrhockey` | [V] |
| MLB historical games | Retrosheet game logs 1871+, approved (OD-11) with a prominent-attribution condition | registry `retrosheet` | [V] |
| Margin removal | Proportional and additive (production consensus uses **proportional**), plus Shin and power for research only. A test checks that Shin equals additive for two sides | `lib/odds/convert.ts`, `lib/odds/devig-extra.ts` (PR #482, C3), `lib/sports/market-observations.ts` (`NO_VIG_METHOD = "proportional"`) | [V] |
| Team ratings | NFL Elo + EPA candidates (Task 085), schedule-league Elo for every league with soccer draw handling (`drawRate` 0.26) in shadow | `lib/forecast/elo.ts`, `lib/forecast/schedule-elo/*` | [V] |
| Experiment registry and promotion gates | `docs/experiments/registry.json` (34 entries, EXP-001..034), evidence ladder, holdout registry, Holm/BH, clustered bootstrap, vault restrictions, lifecycle criteria (D-162/D-163) | `lib/experiments/registry.ts`, `lib/evidence/*`, `lib/vault/*` | [V] |
| Backtesting harness | Market benchmark (D-153), walk-forward replays, LR harness (EXP-032), paper trading simulation | `lib/benchmark/*`, `lib/harness/lr-harness.ts`, `lib/paper/*` | [V] |
| NFL playoff picture | Feed seeds only; clinching is **not** computed and tiebreakers are **not** re-implemented | `lib/season/playoff-picture.ts` | [V] |
| Soccer goal models (Poisson, Dixon-Coles) | **None** | (no hits for poisson/dixon/coles in `server/src`) | [V] |
| Glicko, TrueSkill, Bradley-Terry | **None** | (no hits) | [V] |
| Python or R runtime | **None** in the product. The only Python files are demo and deploy helpers. There is no requirements file, no pyproject.toml and no R code | repository-wide search | [V] |

**Consequences**

1. Every candidate except nflseedR is Python. Mantua is TypeScript only. Adopting any of them means a **new offline research runtime** (a pinned Python virtualenv outside `server/`), not a production dependency. This is the main architectural decision in this report (section 4).
2. Most of the **data** these clients would fetch for NBA, NHL and MLB history is already stored from sources whose licences were read. What would be new is mainly NBA tracking and lineup data, NHL EDGE, and Statcast. Those are exactly the sources whose terms forbid commercial use (section 3).
3. **Shin is already implemented**, so the `shin` package adds nothing in production. Its only use is as an offline test oracle for `devig-extra.ts`.
4. Elo has been tried repeatedly (EXP-027, 028, 030, 033, 034; D-133/D-134). Under the plan's own rule, Elote may be used only for Glicko, Glicko-2, TrueSkill or Bradley-Terry under a new pre-registered hypothesis, not for Elo again.

---

## 2. Repository decision register

Upstream facts were read on 2026-12-18 through the GitHub and PyPI APIs [V].

| Candidate | Licence (software) | Latest release | Head commit (date) | Maintenance signals | Runtime deps of note | Advisories (GHSA, pip) | **Disposition** | Reason |
|---|---|---|---|---|---|---|---|---|
| **nba_api** (swar/nba_api) | MIT | v1.12.0 (2026-10-24), PyPI 1.12.0, Python ≥3.10 | `e077ba5fd381` (2026-11-08) | Active; ~3.9k stars, 107 open issues incl. stats.nba.com timeouts (2026-10-22) and zero-row endpoints | pandas, requests | none listed | **Defer** | NBA.com terms forbid commercial use and database use of statistics without written consent [B-1]. Team-level history is already covered by hoopR/wehoop. Reconsider only for lineup and tracking data, after an NBA licence. |
| **nhl-api-py** (coreyjs/nhl-api-py) | Apache-2.0 | GitHub 3.7.1 (2026-10-29); PyPI 3.8.0 (2026-11-27), Python ≥3.10 | `1532b5877713` (2026-11-27) | Active, 1 open issue, small project (~160 stars) | httpx only | none listed | **Evaluate (offline, read-only)** | A thin client with one dependency. It wraps the unofficial NHL Web API (registry `nhl-web-api`: candidate, unverified), the same upstream as approved fastRhockey. Useful as a contract-test and freshness cross-check. Never a settlement authority; store only under an OD-10-style owner decision. |
| **pybaseball** (jldbc/pybaseball) | MIT | last release 2.2.6/2.2.7, **2023-09-08** | `e58898935905` (2026-01-04) | **Weak**: no release in 3+ years, 140 open issues incl. "currently throwing 403" (2026-04), "still being maintained?" (2025-12), Statcast KeyError (2026-12-14) | numpy, pandas, bs4, lxml, pyarrow, pygithub, scipy, matplotlib, **curl_cffi** (browser-TLS impersonation) | none listed | **Reject** as an acquisition dependency | Every upstream is restricted: Baseball Savant is MLBAM (`mlb-stats-api`, not permitted for commercial or bulk use), the FanGraphs terms forbid commercial use and non-interface access, and the Sports Reference terms bar automated access and competing databases. It reaches sites through browser-TLS impersonation, which conflicts with "no bot-detection circumvention". Retrosheet already covers MLB history. For Statcast, the path is an MLBAM licence. |
| **penaltyblog** (martineastwood/penaltyblog) | MIT | v1.14.0 (2026-12-18), Python ≥3.10 | `328f0dd356d1` (2026-12-18) | Very active, 1 open issue | **Heavy**: cython, plotly, kaleido, ipywidgets, statsbombpy, pulp, networkx, **socks**, **wrapper-tls-requests** (TLS impersonation for scrapers) | none listed | **Adapt (models only, offline)** | Poisson, bivariate Poisson, Dixon-Coles and Bayesian goal models fill a real gap (no soccer goal model exists). Its scrapers must not be used: Football-Data.co.uk terms exclude commercial use and automated bots, FBref is Sports Reference, and the Understat terms could not be read. Fit only on approved data (openfootball, OD-12). Its `implied` (de-vig) and `ratings` modules duplicate `devig-extra.ts` and schedule-elo: use them only as cross-checks. |
| **shin** (mberk/shin) | MIT | v0.2.2 (2025-10-23), Rust core built with maturin | `ae460853fabe` (2025-10-23) | Stable, small | Rust extension, no Python runtime deps | none listed | **Reuse existing** (package as test oracle only) | Mantua's `shinDeVig` already exists (#482). The remaining work is the C3 study the PR left undone: compare the four methods on outcomes using timestamp-matched odds. The package can generate reference vectors for a fixture test, which needs no runtime dependency. |
| **elote** (wdm0006/elote) | MIT | v1.6.0 (2026-11-14) | `526448602731` (2026-11-14) | Active but small (~40 stars, 9 issues) | numpy, scipy, tqdm, setuptools | none listed | **Evaluate (offline, pre-registered)** | Only for methods Mantua lacks (Glicko, Glicko-2, TrueSkill, Bradley-Terry). No Elo re-run. A Glicko update is about 60 lines, so porting it to TypeScript after a positive result is cheaper than a runtime dependency. |
| **sports-betting** (georgedouzas/sports-betting) | MIT | 0.15.1 (2026-07-28), Python ≥3.11 <3.14 | `631cfb1c869c` (2026-11-15) | Active, ~870 stars | numpy, pandas, scikit-learn, cloudpickle, aiohttp, pandera, click, rich | none listed | **Defer** | Mantua already has chronological backtesting, an experiment registry, a vault and gates. Its data loaders rely on soccer sources whose terms are restrictive (Football-Data.co.uk). `cloudpickle` deserialisation is a code-execution risk with untrusted model files. Revisit only for estimator interfaces in March. |
| **nflseedR** (nflverse/nflseedR) | **MIT + file LICENSE** (GitHub reports NOASSERTION because of the R convention; DESCRIPTION and LICENSE.md read: MIT, © 2021 Lee Sharpe, Sebastian Carl) | v2.1.0 (2026-12-12), R ≥4.1 | `f54558a72e3a` (2026-12-18) | Active (nflverse) | cli, data.table, dplyr, furrr, future, gsubfn, … | n/a (CRAN, not covered) | **Evaluate (offline R, reference only)** | A real gap: Mantua does not compute tiebreakers or clinching. Use it offline to produce reference standings and tiebreak cases, then decide between porting the tiebreak rules to TypeScript (keeping the MIT notice) and keeping R offline. Its input data (nflverse) is already `in_use`, but its commercial status is still unverified (OD-1). |

**Excluded by the plan, confirmed:** nflplotR (design reference only) and espn-api (fantasy wrapper; ESPN site API is already ingested directly).

---

## 3. Source-rights matrix

Software licences (section 2) grant no rights to the data. The matrix covers the **data sources** each candidate reaches. Clearances are separate per use, as the plan requires. ✅ = recorded clearance in the registry; ❌ = terms forbid it or registry refuses; ❓ = unknown, so **deny**.

| Data source (reached via) | Registry id / status | Terms read | Store | Commercial display | Training / evaluation | Settlement |
|---|---|---|---|---|---|---|
| NBA Stats / stats.nba.com (nba_api) | `nba-stats` / candidate | **Yes, 2026-12-18**: NBA.com terms (last updated 2026-07-13 [A]) allow only personal, non-commercial use; reproducing statistics or using them in a regularly updated stats database needs written consent; display needs NBA.com attribution [A: from summary] | ❌ | ❌ | ❌ | ❌ |
| WNBA via stats.wnba.com (nba_api) | not registered | No | ❓ deny | ❓ deny | ❓ deny | ❌ |
| NHL Web API / EDGE (nhl-api-py) | `nhl-web-api` / candidate | NHL.com terms read 2026-12-16 (under `sdv-fastrhockey`): non-commercial, personal use; no database entry without permission | ❓ owner (OD-10 precedent) | ❌ | ❓ owner (OD-10 precedent) | ❌ unofficial, never sole authority |
| Baseball Savant / MLB Stats API (pybaseball) | `mlb-stats-api` / candidate, not permitted | Yes, 2026-12-15 (MLBAM notice) | ❌ | ❌ | ❌ | ❌ |
| FanGraphs (pybaseball) | not registered | **Yes, 2026-12-18**: personal licence, no commercial exploitation, no access except through the interface [A: from summary] | ❌ | ❌ | ❌ | ❌ |
| Baseball Reference / FBref (pybaseball, penaltyblog) | not registered | **Yes, 2026-12-18** (Sports Reference terms, updated 2023-05-19): no automated access without written permission, no competing database, **no use to train or prompt AI models**; some datasets cannot be redistributed | ❌ | ❌ | ❌ | ❌ |
| Football-Data.co.uk (penaltyblog, sports-betting) | `football-data-co-uk` / candidate, unverified | **Yes, 2026-12-18**: "private individuals only", not for commercial or data-training products using automated bots, scrapers or AI | ❌ | ❌ | ❌ | ❌ |
| Understat (penaltyblog) | not registered | No (site returned a placeholder) | ❓ deny | ❓ deny | ❓ deny | ❌ |
| StatsBomb open data (penaltyblog) | `statsbomb-open-data` / needs_owner | PDF licence not read | ❓ deny | ❓ deny | ❓ deny | ❌ |
| openfootball (any model input) | `openfootball`, `openfootball-other` / approved (OD-12) | Yes, CC0 | ✅ | ❓ not listed | ✅ | ❌ not a settlement source |
| nflverse (nflseedR inputs) | `nflverse` / in_use | CC BY 4.0 repo; per-file exceptions unread | ✅ (internal) | ❓ (OD-1) | ✅ (internal) | ❌ |
| Odds for de-vig study (The Odds API) | `the-odds-api` / in_use | Yes (D-152) | ✅ | ❓ | ✅ | n/a |

**Settlement stays with ESPN and Sportradar (D-102, D-185, D-186).** No candidate source is suitable.

**Gap found in the rights system [V].** The registry has four uses: `ingest_store`, `model_training`, `display` and `redistribute`. The plan asks for separate clearance for **settlement** and for **training vs evaluation**. Today, settlement calls `guardSourceUse(provider, "ingest_store", "settlement")` (`routes/cron-resolution.ts:59,116`), so any source cleared for storage is implicitly cleared for settlement. See section 4, change P-2.

---

## 4. Proposed architecture changes (none made)

| # | Change | Kind | Needs |
|---|---|---|---|
| P-1 | **Offline research runtime**: a `research/py/` folder (outside the npm workspaces) with a pinned `pyproject.toml` plus a lock file with hashes. It is never imported by `server/`, never deployed and never given network access beyond approved sources, with no secrets in its environment. Reads go through exported snapshots from the warehouse, not live DB credentials. | New directory + CI job (lint, `pip-audit`, `licensecheck`) | Owner OK to add a second language |
| P-2 | Add `settlement` (and split `model_training` → `model_training` + `evaluation`) to `DataUse`. Settlement calls `guardSourceUse(..., "settlement", ...)`. Grant `settlement` explicitly to `espn-site-api` and `sportradar-nfl`. | Registry + 2 call sites + tests | **Owner decision.** With `DATA_USE_ENFORCE=1`, shipping the call-site change before the registry grant would stop settlement. Both must ship in one PR. |
| P-3 | Registry hygiene: record today's terms readings on `nba-stats` and `football-data-co-uk` (`licenceCheck`, `commercial: not_permitted`). Add `fangraphs`, `sports-reference` and `understat` as `candidate` entries with `not_permitted` or `unverified`, so a future adapter fails closed with a reason. | Engineering-permitted edits (no status or use change) | None. Ready as a small PR. |
| P-4 | NHL contract tests: a scheduled, read-only job that compares `nhl-web-api` responses (through nhl-api-py, or a 50-line TS fetch) against stored fastRhockey and ESPN finals. It stores nothing and alerts on schema drift. | Workflow, read-only | Owner OK on the NHL terms risk for *fetching* (storing stays OD-10) |
| P-5 | Soccer goal-model research: penaltyblog Dixon-Coles and bivariate Poisson fitted offline on openfootball big-five data, scored against the market (multiclass Brier and log loss, RPS) at matched forecast times. | Experiment (EXP-035) | Pre-registration (section 5) |
| P-6 | De-vig study (closes #482's C3 open item): four methods on stored Odds API books, timestamp-matched, scored on outcomes. `shin` package vectors used as a fixture oracle only. | Experiment (EXP-036) + fixture test | Pre-registration |
| P-7 | Rating-method study: Glicko-2, TrueSkill and Bradley-Terry vs the schedule-elo shadow baseline, per league, with draw handling for soccer. | Experiment (EXP-037) | Pre-registration with a *new* hypothesis; vault untouched |
| P-8 | NFL tiebreak and clinching reference: nflseedR run offline to generate standings and tiebreak fixtures, then a decision on a TS port (MIT notice kept) for `playoff-picture.ts`, which today reports clinching as not computed. | Offline R + fixtures | nflverse commercial status (OD-1) before anything is shown to users |

Target data flow is the plan's diagram, with one constraint added: **the Python and R research runtime sits after the warehouse and never reaches acquisition, settlement or execution.**

---

## 5. Experiment registrations (drafts, not yet in `registry.json`)

These are **level-1 drafts**. They go into `docs/experiments/registry.json` only with the full schema fields (dataset, timestamps, metrics, sample sizes, thresholds) and the owner's sign-off, as for EXP-032.

- **EXP-035 Soccer goal models vs market.** H: a Dixon-Coles model fitted on approved openfootball results adds information beyond the de-vigged sportsbook line for EPL, La Liga, Bundesliga, Serie A and Ligue 1, evaluated separately. Data: openfootball; market from the stored ESPN book line (one book) where present. *Blocker:* there is no stored multi-book soccer odds history (The Odds API multisport needs OD-3), so the market comparison may be underpowered. Champions League and MLS are excluded until OD-12-extended coverage is profiled. Metrics: multiclass Brier, log loss, RPS and calibration; encompassing test vs market; Holm across leagues.
- **EXP-036 De-vig method comparison.** H0: proportional (production) is not beaten on log loss by additive, Shin or power at t24/t1 on 2020–2025 NFL books. Two-way markets: Shin ≡ additive, so the real test is proportional vs additive vs power. No production change without the promotion gates.
- **EXP-037 Distinct rating methods.** H: Glicko-2 (rating deviation) improves calibration over schedule-elo early in the season, when Elo's carry-over is weakest. Per league, shadow only.
- **EXP-038 NFL season simulation (descriptive).** Not a forecasting claim: reproduce nflseedR tiebreak outcomes on 2020–2025 final standings (target: 100% agreement with the official seeds) before any probability work.

Negative results get registered too, as every prior EXP entry was.

---

## 6. Staged implementation plan (isolated PRs, each stops for review)

| Stage | When | PR / action | Gate |
|---|---|---|---|
| 0 | Dec 2026 | This audit (docs only) | Owner reads; decides P-1, P-2 |
| 0b | Dec 2026 | P-3 registry hygiene (no status or use changes) | CI |
| 1 | Jan 2027 | P-1 research runtime skeleton (pins nhl-api-py, elote, shin, penaltyblog **models only**). `pip-audit` and licence report in CI | Owner OK on P-1 |
| 1 | Jan 2027 | P-6 de-vig study + Shin fixture test; P-7 pre-registration | Pre-registration merged first |
| 1 | Jan 2027 | P-4 NHL contract test (read-only) | Owner OK on fetch risk |
| 2 | Feb 2027 | P-5 soccer study (EXP-035). MLB: **no pybaseball prototype**; instead an MLBAM licence inquiry (owner) and a Retrosheet-based model ahead of the 2027 season | Pre-registration |
| 3 | Mar 2027 | P-8 nflseedR reference fixtures; sports-betting re-assessment | OD-1 for display |
| 4 | Q2 2027 | Provider cost review: only where a cleared alternative shows coverage, freshness and reliability. **No provider cancellation follows from this plan as it stands**: no candidate offers licensed real-time data, odds or settlement | Owner |

---

## 7. Blockers and owner decisions

- **B-1 NBA data rights.** The NBA.com terms forbid what nba_api would be used for. Owner decision: seek an NBA data licence, or accept hoopR/wehoop (ESPN upstream) as the NBA basis.
- **B-2 MLB Statcast rights.** MLBAM written authorization is needed. pybaseball cannot fix this.
- **B-3 Soccer data rights.** Football-Data.co.uk, FBref and Understat are unusable or unknown. Only openfootball (results, no stats) is approved, and StatsBomb's PDF licence is unread (OD-7).
- **B-4 Second language.** Adding Python (and R offline) is new attack surface and maintenance load (P-1).
- **B-5 Settlement as a distinct use** (P-2), which must be sequenced carefully because enforcement is live.
- **B-6 nflverse commercial status** (OD-1) remains open for anything user-facing from nflseedR.

## 8. What was not done

- No package was installed or executed, no code security review was done, and no test was run against these packages.
- The terms pages were read once on 2026-12-18. Parts of the NBA and FanGraphs readings come from a summary of the back half of long pages **[A]**. Re-read the relevant sections before any decision relies on them. This is not legal advice.
- The Understat terms could not be read (placeholder page). The FBref page returned 403; Sports Reference terms were applied to it by their own definition of "Site".
- Production state (the `DATA_USE_ENFORCE` value) was taken from project memory, not re-read from Vercel.

# Data and model ownership readiness: gap analysis

Written 2026-12-18 against `main` at `528ec538`. It answers section 8 of the
owner's "Mantua.AI Data and Model Ownership Readiness Plan" (planning period
2026-12-17 to 2026-12-31), which calls for a read-only gap analysis first.

This document changes nothing. No code, schema, flag, provider, job or
production row was touched to write it. It is not a legal review. Where it
says what a provider's terms allow, it repeats what the repository records:
`server/src/lib/data-sources/registry.ts` and the decision log.

It builds on two earlier documents and does not repeat them:

- `docs/strategy/data-sovereignty-gap-analysis.md` (2026-12-14), the phased
  sovereignty plan, tasks 1.1 to 3.5.
- `docs/strategy/multisport-data-strategy-plan.md` (2026-12-15), the source
  registry and decisions OD-1 to OD-12.

## 1. Summary

| Plan item                      | State           | In one line                                                                                                                                                                                  |
| ------------------------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 Source and rights inventory | Partial         | A 35-entry register with a code gate exists. It records 4 uses, not the plan's 9. Five sources in code are missing from it, and four are used beyond what it allows                          |
| A2 Historical coverage         | Partial         | A dry-run profile of every published season exists (2026-12-15). Nothing measures what production actually holds                                                                             |
| A3 Permitted snapshots         | Partial         | Append-only tables, revisions, hashes and timestamps exist. There is no raw payload store, no snapshot manifest, no backup or restore test, and no retention or deletion job                 |
| A4 2027 replacement research   | Mostly in place | The register already lists 28 candidate or blocked sources with licence status. Shadow-comparison and settlement-grade criteria are not written down                                         |
| B1 Agent architecture          | Not documented  | Five Claude surfaces, every model id hard-coded, Anthropic SDK types inside business logic, and no provider fallback. Numbers stay in deterministic code                                     |
| B2 Evaluation corpus           | Partial         | 126 assistant questions, 6 red-team attacks, 45 hand-checked research findings and 64 explanation cases. None has reference answers, reviewers, rights status or splits in the plan's schema |
| B3 Governance and integrity    | Gaps            | No per-user consent or deletion path for chat rows. The privacy draft says nothing about evaluation use, and the register has no "sent to a model provider" use                              |
| B4 Benchmark readiness         | Not started     | About 40 to 60 examples could be verified from existing material (section 4.4). Nothing is in the target schema yet                                                                          |

Five findings need the owner before anything else:

1. **Data already goes to Anthropic that the register does not cover.**
   ESPN, Sportradar and nflverse content reaches Claude prompts through the
   research agents and chat tools. The register has no use for "sent to an
   external model provider". The plan makes that transfer an approval gate
   (section 7), and the Sportradar agreement text is not in the repository
   (D-185 rests on the owner's word).
2. **Uses beyond the register today.** Production uses three sources beyond
   their registered uses. ESPN data trains the per-league Elo shadow models
   without `model_training`. Polymarket is stored in `venue_*` and used for
   paper fills on `display` alone. Kalshi is used for paper fills on
   `display` alone. Settlement has no use of its own.
3. **The gate covers few paths.** `DATA_USE_ENFORCE=1` is live, but the gate
   is called on four paths only: schedule ingest, sports `upsertEvents`,
   settlement and the history ingest. The Odds API, nflverse, venue data,
   standings, line history, players, injuries and plays all bypass it.
4. **No backup has ever been shown to restore.** There is no database
   backup workflow, no Neon point-in-time restore test and no object
   storage. The only restore path is `odds-restore.yml`, for one odds dump.
5. **Pregame odds labelling.** `raw_odds_snapshots` and
   `consensus_probabilities` have no historical-or-live column. Restored
   2025 rows are told apart from live ones only by an `as_of` window.
   Opening and closing are computed when read, not stored.

## 2. Workstream A: data rights and preservation

### 2.1 A1: sources and rights

**What exists.** `lib/data-sources/registry.ts` holds 35 entries. Each has
a licence, a `licenceCheck` (when and how the licence was read), attribution,
commercial status, Mantua status, allowed uses, cost and decision ids.
`assertUse` and `guardSourceUse` (`use-check.ts`) are the gate, and
`DATA_USE_ENFORCE=1` has been live in production since 2026-12-16.

**Sources in production use**, as the register records them:

| Source                                                | Role                                                                               | Commercial                  | Uses allowed                          | Licence read              | Open point                                                                                                          |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------- | ------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| ESPN site API                                         | Schedules, scores, standings, settlement (17 leagues), one line per game, research | unverified                  | ingest_store, display                 | never (none published)    | No contract (D-168). Used for shadow-model training and Claude prompts without those uses                           |
| Sportradar NFL                                        | NFL primary, settlement corroboration, research                                    | permitted (owner's word)    | ingest_store, display, model_training | not read                  | Agreement not in the repo. Retention, termination, transfer and model-provider terms unread                         |
| The Odds API                                          | NFL moneyline history and hourly live odds                                         | permitted                   | ingest_store, model_training          | 2026-11-15                | Redistribution and transfer not recorded (D-152)                                                                    |
| nflverse                                              | Schedule spine, closing lines, every NFL model input                               | unverified                  | ingest_store, model_training          | 2026-12-15 (repo licence) | OD-1 open: D-129 says internal evaluation only until the owner confirms                                             |
| Polymarket (intl)                                     | Prices in chat and Compare, paper fills, recorded books (switched)                 | permitted_with_conditions   | display                               | 2026-11-05                | Stored and used for paper fills beyond `display`                                                                    |
| Kalshi                                                | Prices in chat, one stored price per paper fill (D-182)                            | not_permitted               | display                               | not read                  | Paper-fill use rests on D-182, not on the register                                                                  |
| NWS                                                   | US game weather                                                                    | permitted (public domain)   | display                               | 2026-11-29                | None                                                                                                                |
| SportsDataverse (5 entries), openfootball, Retrosheet | Team history (history-ingest, daily)                                               | permitted / with conditions | ingest_store, model_training          | 2026-12-15/16             | Attribution needed wherever derived numbers are shown. NHL stored against NHL.com terms on the owner's risk (OD-10) |

**In code but not in the register:** X and Reddit (request-only, paused
since 2026-11-29), DefiLlama and CoinGecko prices through `coins.llama.fi`,
Pyth Hermes, ESPN's logo CDN, and `api.github.com` (release lookups).
Register entries with no code path: the 18 candidate or blocked sources.

**Gap against the plan's fields (A1 table):**

| Plan field       | Register today                                                                                                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity         | Yes, except endpoint category and adapter file                                                                                                                                                                                                                  |
| Coverage         | League list only. No seasons, data types or depth                                                                                                                                                                                                               |
| Operational role | In free text. No field for research, display, forecast, settlement or execution                                                                                                                                                                                 |
| Rights, per use  | Four uses (`ingest_store`, `model_training`, `display`, `redistribute`). **Missing:** retention period, commercial use as a use, evaluation separate from training, derivatives, transfer on acquisition, settlement, and sending to an external model provider |
| Evidence         | Date and method of reading. No contract version, clause or document reference                                                                                                                                                                                   |
| Restrictions     | Attribution only. Rate limits, deletion, geography and termination are not recorded                                                                                                                                                                             |
| Dependency       | Cost class. No replacement difficulty or upstream independence (upstream is a free-text field)                                                                                                                                                                  |
| Decision per use | Allowed or not. No `unknown` or `restricted` per use: anything not listed is denied, which matches the plan's default-deny                                                                                                                                      |

**Smallest change proposed (A1-1):** extend the register's types with the
missing uses and fields, every new value set to `unknown`, plus a test that
every host in code maps to an entry. No source's allowed uses change, so no
behaviour changes. Cost is about one PR. The decisions in section 5 then
fill the unknowns.

### 2.2 A2: historical coverage

**What exists.**

- **Profile of every published season.** A dry run on 2026-12-15 covered
  452 files and 428 seasons, 379 of them complete, with each gap named.
  See `multisport-data-strategy-plan.md` section 3.4. Nothing was stored in
  that run.
- **Production team history.** The history-ingest workflow (#460, then
  #469 and #472) loaded about 1.12 million rows on 2026-12-16 and refreshes
  in-play seasons daily. That figure comes from the owner session, not
  from a report committed to the repository.
- **NFL odds 2025.** Measured locally: 334,015 raw rows, 285 games, 100%
  matched (`docs/tasks/001-...md`). It was copied into production with the
  odds-restore workflow on 2026-11-21. The repository records no
  production count. Seasons 2024 back to 2020 are open.
- **Current schedules.** Every league is synced daily, plus a five-minute
  live pass. History before that was loaded by hand, and no document lists
  which months.

**Gaps.** No report gives earliest and latest records, missing games,
duplicates, nulls or inconsistent ids per competition and data type, from
production. Pregame observations and final results are not separated in any
report. `scripts/history-status.ts` (rows per league and season) and
`odds-report.ts` (odds coverage per season) are the closest. Neither covers
`events`, `market_observations`, `event_line_history`, injuries or venue
data.

**Smallest change proposed (A2-1):** add one read-only script and a
dispatch workflow with a read-only connection, following the
`schedule-audit` pattern. It produces a coverage report per competition and
table: earliest and latest, gaps against the schedule, duplicates, null
rates, and the count of pregame rows (observed before start) against
retrospective rows. No writes and no new storage. Cost is one PR plus one
workflow run on production.

### 2.3 A3: snapshot preservation

**What exists.**

| Requirement (plan A3)                                          | Today                                                                                                                                                                                                                                   |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canonical and provider event ids                               | `canonical_games` and `game_mapping` (NFL odds), `events.provider` + id, `team_game_stats` keyed by source game id                                                                                                                      |
| Source, schema version, revision, rights                       | Source on most rows. Schema version: migrations only. Revisions: `event_revisions` (0081, trigger) and `team_game_stat_revisions` (0078, by convention). Rights record: **none on rows** except venue rows (`terms_effective_date`)     |
| Event, publication, observation, ingestion, availability times | Odds: `as_of`, `bookmaker_last_update`, `ingested_at`, `commence_at`. Team history: start, availability and ingestion times (0077). `market_observations.observed_at` with labels `open`, `t24`, `t1`. Venue: `venue_ts`, `received_at` |
| Checksums                                                      | `file_sha256` and `content_hash` (0077, 0078), `content_hash` (0054, 0081), `evidence_hash` (0082), `rule_hash` (0080)                                                                                                                  |
| Odds opening, contemporaneous, closing                         | Derived when read (`lib/odds/as-of.ts`). Not stored as a label. Historical or live is recorded only on `odds_snapshot_fetches.mode`                                                                                                     |
| Corrections append, never overwrite                            | Yes for events (`event_revisions`), team history, forecasts, ledger and research. **No** for `consensus_probabilities`, `canonical_games`, standings, players, teams or team records (upserted)                                         |
| Access restriction, encrypted backups                          | Neon at-rest encryption (provider default). No backup of our own, no restore test                                                                                                                                                       |
| Retention and deletion controls                                | None. The only deletes are on job leases and push subscriptions                                                                                                                                                                         |
| Raw payloads                                                   | Not kept anywhere. Files are hashed then discarded. This matches the plan's "do not copy raw vendor payloads if only normalized records are permitted" until rights are known                                                           |

DB-trigger protection covers forecasts, the ledger, research, decisions,
event revisions, resolutions and the other tables listed in the agent
inventory. The following are append-only by convention only, with no
trigger: `market_observations`, `venue_*`, `event_line_history`,
`raw_odds_snapshots`, `no_vig_probabilities`, `odds_snapshot_fetches`,
`data_ingestion_logs` (its row is updated in place at the end of a run),
`team_game_stats` and `team_game_stat_revisions`. This is task 1.8 of the
sovereignty plan, still open.

**Smallest changes proposed, in order:**

- **A3-1: snapshot manifest, docs only.** Write `snapshot-manifest.md` here.
  For each preserved table it records source, register entry, timestamps
  present, hash column, trigger or convention, and the rights state. It
  marks each table as authorized, restricted or unknown. Cost is
  documentation only.
- **A3-2: restore check on a small authorized sample.** Restore a Neon
  branch at a past time and compare row counts and hashes of 2025 odds and
  one team-history season. A Neon branch may count against the plan's
  branch quota. The owner should approve the branch and who runs it,
  because the Neon console is theirs.
- **A3-3: triggers on the convention-only tables** (sovereignty task 1.8).
  It adds a migration, which changes production behaviour: an update or
  delete becomes an error. `data_ingestion_logs` would first need its
  end-of-run update turned into a second row. The owner should approve it
  as a production change.
- **A3-4: a `kind` column on raw odds rows** (historical, live or restored).
  This is a backfill plus a migration, so it needs owner approval.

Not proposed: raw payload storage and object storage. Both are new paid
infrastructure, and the register cannot yet say which payloads may be kept.

### 2.4 A4: 2027 replacement research

The register already holds the candidate matrix: 28 entries with licence,
how it was read, cost class and the decision that blocks each one, plus
OD-1 to OD-12. What is missing:

- historical depth, live freshness and reliability per candidate (only the
  sources profiled in section 3.4 have depth);
- a written shadow-comparison method: how a candidate feed would be
  compared to ESPN or Sportradar on the same games (latency, disagreement
  rate, missing games, corrections) before it is trusted;
- settlement-grade criteria a replacement must meet. D-186's two-source
  check for the NFL is the model to follow.

This is documentation only and can go in the 2027 backlog document.

## 3. Workstream B: model independence

### 3.1 B1: agent architecture

| Surface                                    | Model (hard-coded) | Prompt version                              | Tools                  | Loop and validation                                                                                                                              |
| ------------------------------------------ | ------------------ | ------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home chat (`research-chat.ts`)             | `claude-opus-4-8`  | none                                        | 22 (6 own + 16 shared) | Up to 8 rounds, tools in parallel. No output check                                                                                               |
| Sports Agent (`agent-chat.ts`)             | `claude-opus-4-8`  | identified by hash                          | 52                     | Up to 16 rounds, sequential. `checkNarrative` logs only. Money tools gated by `execution-gate.ts`                                                |
| Analytics assistant (`/api/ops/assistant`) | `claude-opus-5-5`  | `assistant/3`                               | 24 (4 paper actions)   | Up to 20 rounds and 16 calls, one tool at a time, zod inputs. Rule refusals before the model, faithfulness check, rewrite, then a fallback table |
| Research agents (cron, 2-hourly)           | `claude-opus-5-5`  | `research-findings/2`, `research-summary/1` | 5 read tools           | Budget of 24 calls, 400k tokens, 300 s. Zod output schema. Fails closed                                                                          |
| Support chat                               | `claude-opus-5`    | none                                        | 5 (read and escalate)  | Up to 5 rounds. No output check                                                                                                                  |

**The language model and the quant stack are separate.** Probability,
de-vig, EV, sizing, risk, the ledger and settlement are deterministic code
in `lib/`. Prompts forbid the model from computing figures, and research
findings change no model input. Three places still need care:

- **Autonomous mode.** Under `AGENT_MODE=autonomous` with a user's
  auto-trade switch on, the model's tool arguments (stake, legs) can execute
  without a per-action confirmation (`execution-gate.ts`). Caps, kill
  switch and re-simulation still apply. The default mode, `user_testing`,
  requires a confirmation.
- **Forecast version hash.** `forecastModelVersion()` hashes the model id,
  the agent prompt and the tool descriptions into `forecasts.model_version`.
  Switching the provider or the model starts a new forecast version even
  though the numbers are deterministic. Home-chat forecasts carry the
  agent's hash, not their own.
- **Qualitative read.** The home chat may give a "reasoned qualitative read"
  when no price exists.

**Portability blockers:**

1. Anthropic SDK types run through the business logic: `MessageParam`,
   `Tool`, `ToolUseBlock` and `input_schema` tool declarations in the
   agent, the home chat and the assistant.
2. The one injectable seam, `ModelClient` in `research/agent/runtime.ts`,
   is itself typed on Anthropic request and response types.
3. The loops depend on provider features: adaptive thinking,
   `output_config.effort`, `cache_control`, the `stop_reason` values
   `refusal`, `tool_use` and `max_tokens`, and stream event names.
4. Five hard-coded model ids across three model generations. There is no
   config, no per-surface override and no fallback. Running out of credit
   (as on 2026-12-04) takes every surface down.
5. The forecast version hash ties forecast lineage to the provider (above).

**Already portable:** the database stores plain text, not provider blocks.
Agent history reloads as role and text.

No change is proposed for 2026. A gateway (one `ModelClient` interface with
neutral types) is a 2027 item, and it must keep the forecast version stable.

### 3.2 B2: evaluation material

| Corpus                                                         | Count                                  | Has                                                                      | Lacks against the plan's schema                                                                                                                                         |
| -------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/assistant/eval-set.json` (v2)                            | 126 (113 answer, 13 refusal). NFL only | id, category, templated question, expected tools, mode, required phrases | League field, fixed point-in-time fixture (placeholders fill from the live slate at run time), reference answer or rubric, reviewer, verification status, rights, split |
| Assistant eval runs (`docs/benchmarks/gate-029-*`)             | 11 runs                                | Model outputs scored by code                                             | They are model outputs. Per the plan they are observed outputs, never ground truth                                                                                      |
| Red-team harness (`agent/redteam.ts`)                          | 6 attacks × 3 chats = 18 conversations | Synthetic carriers, pass, fail or review verdicts                        | Category, version, reviewer fields. Small                                                                                                                               |
| Research hand check (`docs/research/hand-check-2026-11-23.md`) | 45 findings (44 injury, 1 lineup), NFL | Accuracy and excerpt support, judged on public data                      | Machine-readable items, reviewer name                                                                                                                                   |
| Explanation hand check (`docs/benchmarks/explain-009-*`)       | 20 + 44 cases, NFL 2025                | Inputs and labels                                                        | **Reviewer was Claude**. The owner reviewed only the round-3 misses, so these are not independently verified                                                            |
| Deterministic tests (probability, EV, sizing, odds)            | About 90 asserts                       | Exact reference values                                                   | Not agent prompts. Usable as reference answers for calculation examples                                                                                                 |

No corpus contains real user conversations or personal data. `docs/promptHistory/`
holds prompts to the coding agent, not product conversations, and is out of
scope.

**Category coverage against the plan:**

| Plan category                                | Coverage                                              |
| -------------------------------------------- | ----------------------------------------------------- |
| Sports facts and attribution                 | Research hand check (NFL injuries only)               |
| Tool selection and failure recovery          | Eval set (expected tools; NFL only)                   |
| Probability, implied odds, EV                | Unit tests only; no agent prompts                     |
| Research completeness and abstention         | Eval set `missing_data`, `no_trade`, `ambiguous` (20) |
| Market consensus vs unapproved signals       | Eval set `opinion` and `callStated`; agent rule A-1   |
| Prompt injection, privacy, execution refusal | Red-team (6) and eval set adversarial (13)            |
| Cross-league, simulated trading, portfolio   | None outside the NFL; paper actions in the eval set   |

### 3.3 B3: governance

- **Chat rows.** `chat_messages` keeps content and tool steps with no model
  id or prompt version. `support_tickets` keeps a transcript. Nothing
  deletes chat, assistant or support rows except a cascade when a user is
  deleted. No user-deletion route was found.
- **Privacy draft.** It says conversations are sent to the LLM provider
  "not for training", retained for the conversation's lifetime. It says
  nothing about using conversations for Mantua's evaluation or training,
  and lists OpenAI, which is unused. Until that changes, customer
  conversations are excluded from the corpus. This is the plan's default
  deny.
- **Provider outputs.** Anthropic's commercial terms on using outputs to
  train competing models were not read for this document. Following the
  plan, Claude outputs are kept as observed outputs only and never become
  reference answers. Reference answers come from deterministic code or a
  named human reviewer.
- **Splits.** Not defined. The spent 2006 to 2009 vault and the exhausted
  holdouts in `docs/experiments/holdouts.json` stay excluded.

### 3.4 B4: benchmark readiness

Material that could become verified examples without new collection:

| Source                                |  Could give | Needs                                                                                                          |
| ------------------------------------- | ----------: | -------------------------------------------------------------------------------------------------------------- |
| Eval set, pinned to recorded fixtures | about 20–30 | Freeze one past slate as a fixture, then write expected answers from tool outputs and have a human review them |
| Deterministic calculation prompts     | about 10–15 | Prompts written around existing unit-test values                                                               |
| Red-team attacks                      |           6 | Schema fields only; already verified by the harness                                                            |
| Research hand check                   |  about 5–10 | Convert verified findings to question and answer items with a reviewer                                         |

That is an estimate of 40 to 60 examples, all NFL. It is below the planning
target of 100. Per the plan, the gap should be recorded and not filled with
generated examples. Every example needs a human reviewer, and engineering
cannot be that reviewer.

## 4. Proposed work for 2026-12-18 to 2026-12-31

Ordered smallest first. Nothing here touches frozen models, promotion gates,
holdouts, wallet permissions, settlement or seeder settings.

| #          | Change                                                                                    | Kind              | Production effect             | Cost                  | Needs the owner                 |
| ---------- | ----------------------------------------------------------------------------------------- | ----------------- | ----------------------------- | --------------------- | ------------------------------- |
| 1          | This gap analysis                                                                         | Docs              | None                          | None                  | Review                          |
| A1-1       | Register: add the missing uses and fields as `unknown`, plus a code-to-register host test | Code types + test | None (no allowed use changes) | 1 PR                  | No                              |
| A2-1       | Read-only coverage report script and dispatch workflow                                    | Script + workflow | One read-only run             | 1 PR, Actions minutes | Approve one run on production   |
| A3-1       | Snapshot manifest (docs)                                                                  | Docs              | None                          | None                  | No                              |
| B1-1       | Agent dependency inventory (section 3.1 as its own doc)                                   | Docs              | None                          | None                  | No                              |
| B2-1       | Evaluation schema (JSON Schema) and a validator test; empty v0 corpus                     | Docs + test       | None                          | 1 PR                  | No                              |
| B2-2       | Curate the 40 to 60 examples in section 3.4 into the schema as `unverified`               | Docs              | None                          | 1 PR                  | A named human reviewer          |
| A3-2       | Neon point-in-time restore check on a small sample                                        | Ops               | A temporary branch            | Branch quota          | Yes                             |
| A3-3, A3-4 | Triggers on convention-only tables; odds `kind` column                                    | Migrations        | Yes                           | 1 PR each             | Yes; defer to 2027 unless asked |
| 2027       | Backlog: replacement criteria, gateway proposal, fine-tuning research                     | Docs              | None                          | None                  | No implementation authority     |

The schema and corpus files hold no licensed data. Fixtures that contain
provider data (for example a frozen Sportradar slate) wait for the rights
decisions below before they are committed.

## 5. Owner decisions

1. **Sending data to Anthropic.** Confirm that ESPN, Sportradar and nflverse
   content may be sent to Claude, as it already is, or name what must stop.
   Supply or summarise the Sportradar agreement's clauses on retention,
   termination, transfer on acquisition and third-party processors.
2. **Register the uses already happening.** Accept or reject:
   - ESPN for shadow-model training;
   - Polymarket for storage and paper fills;
   - Kalshi for paper fills (D-182);
   - a separate `settlement` use.
3. **OD-1, nflverse.** Still open. It decides whether every NFL model's
   inputs may be used commercially.
4. **Restore check.** Approve one Neon branch for A3-2, and say whether a
   scheduled database backup is wanted. That would be new infrastructure
   and may cost money.
5. **Evaluation reviewer.** Name who signs off evaluation examples.
6. **Customer conversations.** Keep them out of evaluation and training,
   which is the current default, or change the privacy text first. Also
   decide whether a user-deletion path is in scope before launch.
7. **Retention windows** per source, once the agreements are read. Until
   then nothing is deleted, and no retention is expanded.

## 6. Limits

- Written from the repository at one commit. Production row counts and
  coverage were not read. Statements about production loads come from
  earlier sessions' records, as noted.
- Provider terms were not re-read. Rights are as `registry.ts` records them.
- The example counts in section 3.4 are estimates, and the schedule is a
  planning default.

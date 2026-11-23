# Task 030 — Research agents: summaries with evidence and source attribution (P2, Stage 2)

Owner brief, 2026-11-23. Branch `030-research-agents`.

## Description

Research agents gather outside information about NFL games from approved
sources only, and record it as structured findings: one claim each,
linked to canonical game, team and player ids, with its sources, times,
reliability tier, a short verbatim excerpt, whether Mantua's inputs
already hold it, and whether the market has moved since. Conflicting
findings are shown side by side. Game and slate summaries, and a new
"External evidence" section in Task 021 theses, are written only from
findings, and every sentence cites them. Findings never change a model
input or a probability; they can only raise an alert, send a Task 020
call to Investigate, or ask for a Wait to be re-evaluated, by three
documented rules.

## Sources (owner approval 2026-11-23, D-168)

Approved, list version 1 (`docs/sources/research-sources.md`):
Sportradar NFL (official), nflverse injury reports and weekly rosters
(official), and the ESPN site API (established outlet; the owner approved
it for production use, not only prototyping). Not approved: the X API.
The local Sportradar trial key was rejected on 2026-11-23, so its fixtures
follow the documented shape.

## Success criteria

- Agents produce structured findings from approved sources, with
  attribution, times, reliability and both checks.
- Conflicts are detected and shown with both sides.
- Summaries and the thesis "External evidence" section cite findings for
  every sentence.
- Faithfulness checks pass, and the hand check and timeliness results are
  reported.
- Findings never change probabilities. Agents have no write or trading
  tools.

## Failure conditions

- Using a source before approval, or scraping outside the approved list.
- Any statement without a source, or a summary stating its own
  probabilities.
- Following instructions found in fetched content.
- Storing or showing full articles.
- Findings changing model inputs automatically.

## Decisions taken in the build

- **The agent proposes, the runtime decides.** The model chooses which
  approved feeds to read and writes each claim with record ids and
  excerpts. Entities, times, tiers, the checks and importance all come
  from the records and Mantua's data, never from the model.
- **Model and prompts pinned:** `claude-opus-5-5`, adaptive thinking,
  effort medium for findings and low for summaries; prompt versions
  `research-findings/2` (version 1 for the first run; version 2 asks for
  excerpts holding the player's name and one sentence per claim) and
  `research-summary/1`; both recorded with
  every run. SDK 0.91.1 has no typings for server-side refusal
  fallbacks, so a refusal ends the run with no findings (fail closed).
- **Budgets enforced by the runtime:** 24 tool calls, 400,000 tokens and
  5 minutes per run by default. Exceeding any ends the run with no
  findings, recorded as `budget_exceeded`.
- **A finding's key is one source's line on one subject** (source, type,
  players or teams, games). The same story told several times merges
  into one finding with all its records; a new status or new records make
  a new version; a retraction is a version with status `retracted`.
  Different sources stay separate findings, so a disagreement is always
  visible.
- **Excerpts are at most 20 words and verbatim**; records keep metadata,
  a default excerpt and a content hash, never the text. A premium ESPN
  item keeps only its headline.
- **Faithfulness is deterministic:** every name, number and status in a
  claim must appear in its excerpts (or be the outlet it attributes);
  every summary sentence must cite active findings that state what it
  says; probability, price, hype and trading words fail.
- **Summaries fall back to the template** (each claim verbatim, plus each
  conflict) whenever the model's summary fails a check, so no summary is
  stored unchecked.
- **Injection:** fetched records pass through the Phase 8 untrusted-data
  envelope; a record with instruction-like text is flagged, its excerpt
  withheld in storage, and it may not be cited.
- **"Already in Mantua"** compares with Task 004's injury report rows as
  known at the run's as_of (lineups: unknown; coaching, travel, other:
  not applicable). **"Already priced"** compares the home-win mid before
  publication with the latest (Task 012 Polymarket books, else Task 001
  consensus); a move of 2 points or more is "moved".
- **Decision rules R-1 to R-3** (`research/rules.ts`, version 1): alert on
  high-importance news not in Mantua before kickoff; Task 020 lists such
  findings under "what to check" (Investigate); a medium or high finding
  from an official source, or not in Mantua, re-evaluates an open Wait.
- **Production runs are the owner's switch** (`RESEARCH_AGENTS`), with the
  repo secret `ANTHROPIC_API_KEY` the owner adds; every two hours.

## Edge cases

- **Rumours from a lower tier:** recorded with the established tier; the
  prompt asks for attribution ("ESPN reports…"); conflicts with an
  official report are labelled.
- **Retracted or corrected stories:** a retraction version; a status
  change is a new version of the same line.
- **Syndicated stories:** merged into one finding per source line.
- **Paywalled content:** headline only.
- **Conflicting publication times:** a finding's time is its earliest
  source's; conflict rules use publication times.
- **Common player names:** a name without an id links only to the one
  rostered player on a team the record names; otherwise the proposal is
  rejected ("needs confirmation").
- **Games with no news:** an empty summary ("No findings").

## Evaluation

- Faithfulness: the runtime checks every claim and sentence before
  storing; `research-eval` re-checks everything stored. Tests include
  statements that must fail.
- Hand check of 30 findings and timeliness on replayed weeks: these need
  stored findings from real runs. ESPN's API does not serve past news
  (its athlete filter is ignored), so a past week cannot be replayed from
  it; timeliness is measured on weeks recorded from the first run
  onwards, against the official report's release time. The first
  production run was on 2026-11-23; the week 12 reports are the first
  measurable ones.
- Hand check: `docs/research/hand-check-2026-11-23.md`.

## Checklist

- [x] Source research and recommended list; owner approval recorded.
- [x] Readers for the approved sources, URL allowlist, fixtures.
- [x] Entity linking with confirmation for names.
- [x] Findings schema, validation, versions, retractions, conflicts.
- [x] "Already in Mantua" and "already priced" checks.
- [x] Agent runtime: tool allowlist, budgets, schema-checked output,
      injection resistance, pinned model and prompt versions.
- [x] Cited summaries with template fallback; thesis "External evidence".
- [x] Decision rules R-1 to R-3; Task 020 Investigate from findings.
- [x] Insert-only storage (migration 0054); run and evaluation scripts
      and workflows.
- [x] Hand check: all 45 findings of the first production run
      (`docs/research/hand-check-2026-11-23.md`): 45 accurate, 44 supported
      by their excerpts, 45 entities right, 45 attributions right; the three
      checker gaps it found are fixed.
- [ ] Timeliness results (after the week 12 final reports).

# Task 097 — Polymarket Terms of Use: draft reading for D-139

Owner, 2026-11-04: "complete permission … to complete the task list."
D-139 (2026-11-04) leaves one question open: whether an internal,
non-redistributed evaluation ledger, built by calling the documented
public Gamma / CLOB endpoints and storing `t24` / `t1` quotes in
Mantua's own database to benchmark its forecaster, falls inside
Polymarket's licence. The owner records the final position in D-139;
this task drafts the reading they sign off on.

## Task description

A documents-only task, `docs/audits/2026-11-05-polymarket-terms-reading.md`:
the relevant clauses of the Terms of Use (effective 2026-08-11), a
clause-by-clause reading against the ledger described above, a draft
position (permitted / not permitted / needs counsel) with reasoning, and
a "could not verify" list. A short "Draft reading, 2026-11-05" paragraph
appended to D-139 links the document and states that the position is
pending the owner's sign-off. No code, no data pulled, no integration.

## Success criteria

- [x] Every clause relied on is quoted, with its provenance stated
      (full text read, or search excerpt), and never paraphrased as if
      it were quoted.
- [x] The reading answers, clause by clause, the questions D-139 asks:
      the "Data" definition and who the data-access restriction binds;
      storing, caching, data mining, commercial use, machine learning,
      redistribution; who the licence is granted to; API-specific terms;
      geographic restrictions on API access.
- [x] A draft position is stated with its conditions, marked DRAFT, and
      the D-139 addendum says the position is pending the owner's
      sign-off.
- [x] The "could not verify" list names each page that could not be
      read and each clause whose section number or full wording is
      missing.

## Failure conditions

- Any fetch of venue quote data into the repository or the database —
  none.
- Presenting a search-engine excerpt or a paraphrase as a verbatim
  quotation — none; provenance is marked on every quotation.
- Recording a final position in D-139 — none; the addendum says
  "pending sign-off" and the owner writes the final line.

## How the full text was obtained, recorded

- First pass (commit 2747e56): `polymarket.com`, `docs.polymarket.com`,
  `help.polymarket.com`, `builders.polymarket.com`,
  `institutional.polymarket.com` and `web.archive.org` were all denied
  by the cloud research environment's network policy on 2026-11-05, so
  the document was excerpt-based and said so.
- Second pass (commit a3fa794): the full Terms, the geoblock list, the
  rate-limits page, the builder program page and the two secondary pages
  were fetched and rendered on the owner's machine at about 01:12 UTC
  and the document was rewritten from the full text, every clause under
  its rendered section number. The excerpt provenance marks are gone;
  the remaining gaps are in the document's § 6.

## Out of scope, recorded

- The proof of concept itself (P1.2), which waits on the signed-off
  position.
- Asking Polymarket in writing whether Mantua is a "Capital Market
  Client": the document names it as one of two ways to close the open
  question; the owner decides whether to send it.
- Roadmap P0.2 (shadow-Elo flag on Vercel) and the cron-job.org
  live-sync check, run in the same session: both blocked (tokens absent,
  hosts denied); reported to the owner outside this task.

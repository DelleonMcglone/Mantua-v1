# 2026-11-04 — Closing line: strict pre-kickoff cutoff (Task 089)

Owner, reading the P0 readiness assessment
(`docs/audits/2026-11-04-p0-readiness-assessment.md`, finding P0.3-12 on
PR #184): "P0 — Closing-line capture can occur after kickoff — Audit
existing records and design a strict pre-kickoff cutoff." Then, after
Step 0 of the pairing correction shipped: "continue the Prioritized
Development Roadmap"; asked which item next, chose the closing-line cutoff
on its own branch.

Refined as Task 089: (1) the write path keeps the 15-minute grace window
but never writes post-kickoff data — the book line is the feed's only
before kickoff, else the last pre-kickoff observation; the pool price is
the last capture stamped before kickoff; (2) the read path drops any
stored closing reference captured at or after kickoff, flags the record,
fills from the last pre-kickoff observation, and counts the affected rows
in `/api/calibration.totals.closingCapturedAfterKickoff`. Why this shape:
the owner asked for an audit of existing records and a cutoff; with no
database access from this session the audit became a standing number on
the public report, and the cutoff was placed at both ends so historical
rows and future rows obey the same rule without rewriting the ledger.

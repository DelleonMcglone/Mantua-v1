# Forecast scorecards

Roadmap P0.4 (Task 090): a versioned, reproducible record of how Mantua's
forecasts have done, rendered from one `/api/calibration` response. One
file per render, dated; the raw JSON sits beside it so the document can be
re-rendered byte for byte, and the Markdown prints the input's SHA-256.

```bash
# Against the deployed API (public, no auth); writes docs/scorecards/<today>-calibration-scorecard.{md,json}
npm run scorecard -w @mantua/server -- source=https://www.mantua.ai/api/calibration

# One slate only (UTC kickoff window, [from, to))
npm run scorecard -w @mantua/server -- source=https://www.mantua.ai/api/calibration from=2026-11-01 to=2026-11-02

# Re-render a saved report
npm run scorecard -w @mantua/server -- source=docs/scorecards/2026-11-04-calibration-scorecard.json out=/tmp/again.md
```

**From GitHub (no local setup):** Actions → `scorecard` → Run workflow
(Task 093). The runner renders against the live API, uploads the two files
as an artifact, and pushes them to a branch `scorecard/<date>-<run id>`;
open a pull request from that branch to keep the record. The inputs are
the same `source`, `from` and `to` as the command above.

What a scorecard separates, by section, and never adds up:

1. **Sample** — ledger counts; shadow rows are counted here and scored only in §4.
2. **Forecast quality** — the legacy independent model against its forecast-time reference, with calibration bins and slices.
3. **Matched games** — independent vs sportsbook line, home perspective, paired Brier with an interval.
4. **Shadow models** — each shadow version paired with the legacy view; favourite bands, subgroups, disagreement with the close, the predeclared promotion criteria (and, from Task 088, the equal-information block).
5. **Market movement and CLV** — evidence, not profit; executable and reference-only sets kept apart.
6. **Hypothetical simulation** — never executed; assumptions printed.
7. **Human-in-the-loop and autonomy readiness** — reported, never acted on.
8. **Limitations** — generated from the report's own counts (sample size, minimum detectable difference, alignment, closing-line provenance).

Realized execution results are not in this document: they live on the
chain-derived agent ledger (`/agents/<handle>`).

Conventions: commit the `.md` and the `.json` together; never edit a
rendered scorecard by hand — change the renderer (`SCORECARD_VERSION` in
`server/src/lib/forecast/scorecard.ts`) and re-render.

Since Task 104 (2026-11-05) section 1 carries a forecast-coverage table:
resolved regular-season games in the window against the ledger's rows by
kind. Scorecards rendered before it have no table and say so.

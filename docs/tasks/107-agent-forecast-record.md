# Task 107 — Forecast record on the public agent page (roadmap P2.3)

Owner, 2026-11-06: "start P2.3 now".

## Task description

Roadmap P2.3: build on the chain-derived agent ledger and the forecast
evaluation modules; surface sample size, Brier score, calibration,
baseline comparison, model version, source provenance and outcomes;
separate simulation results from chain-verified fills and realised P&L;
never show wins selectively or present noisy early results as
established. Task 070 already gives the public page the trading half
(every fill, every market, the mode breakdown, the simulated block, the
digest). This task adds the forecast half.

- `server/src/lib/agent/forecast-record.ts` (pure, with
  `forecast-record-types.ts` and `forecast-record-limits.ts`): the
  owner's ledger rows scored as the calibration report scores them —
  unique views, settled pregame only, Brier and log loss for the agent
  and for the sportsbook reference, the paired difference on views that
  had a reference, the smallest gap an interval could clear at that n,
  calibration bins, outcomes (won / lost / pending / voided), provenance
  (model versions, sources, actions with counts, ledger span), and
  generated limitation sentences. Evaluation rows (`shadow_elo`,
  `checkpoint`) are dropped inside the function.
- `forecast-record-read.ts`: `readScoredRecords(db, { userId })` — the
  reader gains a per-user filter — then the pure function.
- `routes/agents-public.ts`: `forecasts` on `GET /api/agents/:handle`,
  computed in the same cached block as the ledger. No new parameter; the
  route still accepts nothing that filters by outcome.
- Client: `reputation-types.ts` mirrors the shape; `forecast-record-rows.ts`
  (pure, tested) maps it to rows; `ForecastRecord.tsx` renders them as a
  section titled "Forecast record (not a trading record)" between the
  metric tiles and the mode breakdown.

## Success criteria

- [x] Pure record verified on a fixture: evaluation rows excluded,
      post-kickoff rows counted but not scored, reference scored only on
      views that had one, paired difference and noise floor computed,
      outcomes include losses, provenance sorted with counts, empty input
      yields a zero record with a sentence saying so.
- [x] Limitations name the thin sample, the untradeable reference, the
      excluded post-kickoff rows and the no-filtering rule.
- [x] Client rows: the reference gap is toned flat inside the noise floor
      and directional beyond it (negative favours the agent); bins render
      band, n, predicted, observed, gap; empty record renders dashes,
      never NaN.
- [x] Server: tsc, eslint --max-warnings 0, prettier; forecast-record,
      agents-public and calibration tests pass. Client: tsc, eslint,
      prettier; forecast-record-rows and reputation-core tests pass.

## Failure conditions

- A forecast score presented as money — the section title and the
  limitation sentence say otherwise, and realised P&L stays in the ledger.
- A route parameter that filters the record — none added.
- Evaluation rows counted as the agent's forecasts — excluded in the pure
  function and asserted.

## Edge cases

- An owner with no forecasts: a zero record with "No forecasts … yet".
- A view with no sportsbook reference at forecast time: scored for the
  agent, absent from the reference line and the paired difference.
- Model version changes with every prompt edit; the provenance lists each
  with its count rather than hiding the fragmentation.

## Out of scope

- A per-agent closing-line-value or simulation block: CLV and the
  simulation stay platform-wide in `/api/calibration`.
- The roadmap's P2.2 opportunity display, which waits for venue evidence.

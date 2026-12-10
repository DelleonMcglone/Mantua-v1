# Mantua Generative Research UI

## Claude Code implementation specification

Repository: https://github.com/DelleonMcglone/Mantua-v1

## 1. Objective

Transform Mantua's text-heavy conversational research experience into a visual, agent-native research interface. Render relevant charts, comparisons, metrics and tables alongside concise agent interpretation in both Analyst Chat and Agent Chat. Preserve the existing research, wallet, execution and consent architecture.

## 2. Instructions to Claude Code

Inspect the current branch, repository instructions (including CLAUDE.md and AGENTS.md where present), working tree, existing conventions and actual tool response schemas before editing. The paths below were identified during a source review of main; verify them against the current checkout. Do not overwrite unrelated changes. Implement incrementally, starting with P0. Run relevant tests after each increment. Do not deploy, push, or change production configuration without authorization. Report changed files, tests, limitations and remaining work.

## 3. Existing architecture

The reviewed client uses React 19, TypeScript 6, Tailwind CSS 4, Vite 8 and Lucide React. It has custom SVG charts and no dedicated charting dependency in client/package.json. The server uses Anthropic and Zod. Both conversational surfaces use SSE with text, tool_start, tool_result, done and error events (and session where applicable).

| File                                                    | Existing role                                                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| client/src/features/analyze/AnalyzePanel.tsx            | Analyst chat; TurnView renders source pills and RichText; inspect whether tool result data is retained |
| client/src/features/agent/CircleAgentChat.tsx           | Agent chat; StepCard and renderResult already render structured tool cards                             |
| client/src/features/agent/chat-text.tsx                 | Shared plain prose rendering                                                                           |
| client/src/features/agent/message-parts.ts              | Ordered text and tool parts                                                                            |
| client/src/lib/chat-stream.ts                           | Shared SSE event types and parsing                                                                     |
| client/src/features/agent/MatchupBriefCard.tsx          | Matchup summary                                                                                        |
| client/src/features/agent/SlateCard.tsx                 | Slate intelligence                                                                                     |
| client/src/features/agent/PredictionMarketCard.tsx      | Venue pricing                                                                                          |
| client/src/features/agent/ResearchDossierCard.tsx       | Research findings                                                                                      |
| client/src/features/agent/SummaryCard.tsx               | Structured summary rows                                                                                |
| client/src/features/agent/agent-cards.ts                | Existing card types and formatting                                                                     |
| client/src/features/markets/detail/PriceChart.tsx       | Market price SVG chart                                                                                 |
| client/src/features/markets/detail/ChartAnnotations.tsx | Event annotations                                                                                      |
| client/src/features/aggregator/HistoryChart.tsx         | Historical visualization                                                                               |
| client/src/features/reputation/ForecastRecord.tsx       | Forecast record                                                                                        |
| server/src/routes/analyze-chat.ts                       | Read-only analyst SSE endpoint                                                                         |
| server/src/lib/research-chat.ts                         | Research tool orchestration and streaming                                                              |
| server/src/lib/analyst-sports-tools.ts                  | Shared read-only sports tools                                                                          |
| server/src/lib/benchmark/charts.ts                      | Static reliability and sharpness SVG generation                                                        |
| server/src/lib/odds/                                    | Historical odds and consensus infrastructure                                                           |

## 4. Architecture and constraints

Use the existing SSE protocol initially. Successful tool results should flow through validated adapters into a shared visualization registry. The LLM provides interpretation; deterministic application code selects and renders supported visualizations from canonical data. Never parse prose to manufacture chart data or execute model-generated HTML, SVG or JavaScript.

```mermaid
flowchart TD
 A[User prompt] --> B[Existing agent and research tools]
 B --> C[Existing SSE stream]
 C --> D[Ordered message parts]
 D --> E[Validated tool result adapters]
 E --> F[Shared visualization registry]
 F --> G[Charts and metrics]
 D --> H[Source pills and narrative]
 G --> I[Analyst Chat and Agent Chat]
 H --> I
```

Proposed directory (adapt to existing conventions and avoid duplicating existing components):

```text
client/src/features/visualizations/
  VisualizationRenderer.tsx
  visualization-registry.ts
  visualization-types.ts
  visualization-adapters.ts
  ProbabilityBar.tsx
  TeamComparison.tsx
  MarketDivergence.tsx
  VenueComparison.tsx
  ProbabilityHistory.tsx
  LiveGameChart.tsx
  CalibrationChart.tsx
  MetricCard.tsx
```

Use a discriminated union of supported visualization kinds with stable IDs, source labels, timestamps, units, outcome identity and typed data. Validate unknown tool payloads at runtime using existing project conventions; TypeScript casts alone are insufficient. Prefer existing SVG primitives and design tokens. Consider Recharts only if interactive or multi-series requirements justify a new dependency; document that decision first. Do not add TradingView or ECharts by default.

### Integration details

- Inspect Analyst Chat's ChatStep and tool_result handler. Retain successful result data if it is currently discarded; preserve ordered message parts, loading states, error states and source pills.
- Extract or reuse read-only card rendering from Agent Chat rather than importing wallet execution logic into Analyst Chat.
- Use stable tool call IDs and deduplicate repeated visualizations for the same dataset. Keep charts stable while narrative tokens stream.
- Render only meaningful visualizations relevant to the requested analysis; avoid one chart per tool call when calls are intermediate or redundant.
- Unsupported, malformed, empty or failed results must gracefully fall back to existing prose/source behavior.
- Keep history and follow-up context behavior intact. Do not assume existing plain-text history persists chart data; verify follow-up semantics and document any limitations.
- Keep analyst authorization, quotas, tool boundaries, wallet consent and execution behavior unchanged. No additional privileged data exposure.

## 5. P0: Core visual research

### 5.1 Matchup probability and team comparison

Tools: `mantua_analyze_market`, `get_team_stats`, `get_head_to_head`, `mantua_season_analysis`.

Show matchup identity, market consensus probability for each team, and paired bars for available team metrics. Candidate metrics: points scored/allowed per game, passing/rushing yards, third-down and red-zone conversion. Only render metrics present in verified payloads; confirm matching season, aggregation period and units. Use a shared scale within each metric, not across unlike units. Label lower-is-better metrics appropriately. Distinguish sportsbook consensus, venue quotes and independent model forecasts. Include a concise interpretation and sources.

Illustrative fixture only: PHI 64%, DAL 36%; points per game 27.4 vs 22.1; points allowed 19.2 vs 24.6. Never hardcode these values in production.

### 5.2 Slate divergence scanner

Tools: `mantua_probability_gaps`, `mantua_slate_intelligence`.

Show a ranked horizontal diverging bar chart centered at zero, with signed percentage-point differences and named outcomes. Example: +6.2, +3.8, +1.5, -2.4, -5.6 pp. Compare like-for-like probabilities for the same outcome and game state. Distinguish a model-vs-reference gap from a venue-vs-venue gap. Do not describe divergence as actionable edge unless supported by model status, execution data and costs. If no independent production model exists, omit model divergence or clearly indicate consensus-only status.

### 5.3 Cross-platform pricing

Tools: `mantua_prediction_market_prices`, `mantua_compare_platforms`.

Show aligned horizontal bars or dot plots for Polymarket, Kalshi, sportsbook consensus and Mantua model (only if active). Display quote type, timestamp, game state, missing values and fees where supplied. Never present a midpoint or sportsbook reference as an executable Mantua price. Preserve existing venue comparison cards and disclosures.

### 5.4 Historical probability movement

Reuse `PriceChart.tsx`, `HistoryChart.tsx`, annotation primitives and existing odds reads where appropriate. Show timestamped line series, source, current observation and change in percentage points. Offer 6H, 24H and 7D ranges only where supported by actual coverage. Keep sportsbook consensus and executable market history separate. Do not fabricate historical observations or silently extrapolate. The reviewed PriceChart adds synthetic anchors and duplicates singleton points for display; do not carry these into research charts as if they were observed data. Show gaps, singleton observations and unavailable history honestly. Annotate verified events without asserting causation. If current tool payloads lack history, add a narrowly scoped read-only data contract in a separate increment after verifying existing endpoints.

## 6. P1: Advanced quantitative intelligence

### 6.1 Live game intelligence

Tools: `get_live_game_state`, `get_play_by_play`. Show score, period, clock, scoring by quarter, yards, first downs and turnovers when available. Label live data as of its actual timestamp; never mix live and pregame probabilities without explicit distinction.

### 6.2 Multi-model comparison

Show consensus baseline and eligible independent forecasts, model versions, disagreement and uncertainty when available. Clearly distinguish shadow, inactive and production models. Do not imply an ensemble exists unless actually served. Do not expose internal shadow results publicly without checking existing product policy.

### 6.3 Forecast calibration

Reuse benchmark reliability/sharpness calculations and forecast records. Show predicted probability vs observed frequency, ideal diagonal, bin counts, evaluation period, model version and Brier score against a matched market baseline. Require resolved, aligned out-of-sample observations; do not claim improvement from incomparable samples. Display insufficient-data states.

### 6.4 Expected value simulator

Read-only interactive calculator, not an order form. For a binary contract paying $1, price c in dollars, probability p, quantity n: cost = n*c; gross expected profit = n*(p-c); expected return = (p-c)/c for c>0. Label assumptions, fees, slippage and uncertainty. Example fixture: 64 cents, 68% probability, 100 contracts yields $64 cost and $4 gross EV before costs. Do not default an inactive model to a purported independent probability. No execution without existing confirmation flow.

### 6.5 Portfolio intelligence

Authenticated only. Use existing portfolio and paper portfolio data. Show exposure by event/outcome, P&L history only when actual history exists, and concentration metrics. Keep simulated and real balances separate. Never infer correlations or risk estimates without sufficient data.

## 7. P2: Contextual orchestration

Add prompt-aware visualization selection, range controls, chart-specific follow-up prompts and multi-component layouts. Prefer deterministic selection initially; if later adding model-selected visualization intents, constrain them to a validated allowlist referencing existing tool result IDs. Never allow the model to supply unverified numeric chart values. Maintain accessibility and mobile responsiveness.

## 8. Design and UX requirements

- Use existing Mantua theme tokens, typography, spacing and card patterns; support existing light/dark themes where applicable.
- Put the most relevant visual near its corresponding narrative, with compact titles, readable units, legends and source/as-of metadata.
- Avoid redundant text and chart overload. Prefer a few useful visuals to a dashboard embedded in every answer.
- Provide accessible labels and textual equivalents for charts, keyboard-operable controls, adequate contrast and non-color-only distinctions.
- Ensure no horizontal overflow on mobile. Handle long team names, nulls, zero values and large datasets.
- Preserve existing plain-prose conventions and prediction-market disclosures.

## 9. Implementation sequence

| Phase | Priority | Scope                                                              | Preliminary effort   |
| ----- | -------- | ------------------------------------------------------------------ | -------------------- |
| 1     | P0       | Shared registry, adapters, Analyst Chat integration                | 2–3 development days |
| 2     | P0       | Probability, team comparison, divergence, venue and history charts | 3–5 days             |
| 3     | P1       | Live game, multi-model, calibration, EV and portfolio              | 4–7 days             |
| 4     | P2       | Contextual orchestration and interactive refinements               | 5–10 days            |

Estimates are planning placeholders, not commitments. Re-estimate after inspecting actual payloads and test coverage. Implement Phase 1 and the first two Phase 2 components as a vertical slice before expanding. Reuse the same renderer in both chat surfaces. Do not start P1/P2 until P0 acceptance criteria pass or blockers are documented.

## 10. Testing

Use existing repository test conventions. Add adapter/registry unit tests for valid, missing, malformed, stale and unsupported payloads; probability units (basis points vs percent vs fractions); same-outcome alignment; inactive model behavior; zero values; and pregame/live separation. Test ordered streaming, duplicate tool calls, errors, cancellation and fallback behavior. Extend `client/e2e/analyst-pills.spec.ts` or appropriate existing Playwright tests to verify chart rendering alongside source pills and prose, mobile layouts, and unchanged agent confirmation flows. Use deterministic fixtures, not live market dependencies. Run client typecheck, lint, tests, build and relevant e2e commands using the repository's package manager. Run server tests if server contracts change. Report exact commands and outcomes; do not claim tests passed if not run.

## 11. Acceptance criteria

- [ ] Analyst Chat automatically displays relevant visualizations from successful structured tool results.
- [ ] Agent Chat reuses shared read-only visualization components without regressing existing cards.
- [ ] Every numeric value is traceable to a validated tool result or explicitly labeled user-entered simulation.
- [ ] Market quotes, consensus and independent forecasts are clearly distinguished.
- [ ] Inactive models are not presented as independent forecasts.
- [ ] Missing or malformed data never produces fabricated observations or crashes.
- [ ] Charts remain stable during streaming and source pills remain available.
- [ ] Desktop and mobile layouts are accessible and usable.
- [ ] Narrative complements the visual evidence rather than repeating every number.
- [ ] Wallet, authentication, quotas, consent and trade flows remain unchanged.
- [ ] Follow-up questions preserve existing conversational behavior; any additional chart context requirements are documented.
- [ ] Relevant automated tests pass and changes are documented.

## 12. Deliverables and reporting

Provide a concise implementation summary, changed file list, architecture decisions, supported tool-to-visualization mappings, test results, screenshots if obtainable through existing test infrastructure, and remaining blockers. Update relevant repository documentation following existing task conventions. Keep commits logically scoped if committing is authorized.

## 13. Review limitations

This specification is based on a targeted review of main, not a running application or exhaustive schema audit. The exact response fields, availability of historical series, current model serving status and persistence of tool data require verification. All numerical examples are illustrative fixtures. The proposed directory, chart selection policy and phased rollout are recommendations, not existing implementation. No repository changes were made during the review.

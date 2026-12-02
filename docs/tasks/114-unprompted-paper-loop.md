# Task 114 — The unprompted agent paper-trading loop (PT-010)

Owner, 2026-11-08: "build the unprompted agent paper-trading loop" — the
one roadmap item Task 109 left open.

## Task description

Every hour, for every user who opted in and already runs a paper
portfolio, the agent reads the pregame slate and paper trades the
matchups whose brief says **Paper trade**, under that user's paper limits,
recording a thesis on every fill. Simulated only: no USDC moves, no agent
wallet is touched, and nothing here reaches the real execution path.

### Policy (the user's explicit limits)

- `paper.autoLoop` (default **false**): the opt-in. The loop never acts
  for a user who has not switched it on, and never for a user without an
  active paper portfolio (starting one is itself a deliberate act).
- `paper.autoLoopStakeUsd` (default 10): the stake of each unprompted
  paper trade, capped by the existing `maxStakePerTradeUsd`. The existing
  `dailyBudgetUsd` bounds the day; `MAX_LOOP_TRADES_PER_RUN = 5` bounds a
  tick.

### Server

- `lib/paper/paper-loop-core.ts` (pure, tested): `candidateFromBrief`
  keeps only briefs whose decision is Paper trade and quotes the **paper
  side's** probability (the opponent's when Mantua is below the
  reference); `loopThesis` writes the fill's thesis from the brief (side,
  rating, confidence, gap, top two drivers, "Simulated; no USDC");
  `planLoopTrades` orders candidates by disagreement, takes one per game,
  skips games already held, and runs each through `checkAgentPaperTrade`
  so the per-trade limit, the daily budget and the master `enabled` switch
  all apply; `loopStake` is the opt-in stake capped by the per-trade limit.
- `lib/paper/paper-loop.ts`: lists opted-in active policies, analyses the
  pregame slate once (36 h window, scheduled games only, both venues in
  the brief, forecast sink), then per user: active portfolio, settled
  positions, open-game set, spent today, plan, quote (`quotePaperTrade`),
  place (`placePaperTrade` with actor `agent`, thesis, probability), and
  one audit row per attempt (`agent_paper_trade`, success or the refusal
  reason).
- `routes/cron-paper-loop.ts`: `GET /api/cron/paper-loop` behind the cron
  secret; returns scanned games, candidates, and per-user placed/skipped.
- `.github/workflows/paper-loop.yml`: hourly tick with the repo's
  `CRON_SECRET`, like the combos and live-sync workflows.

### Client

- `PaperLoopSettings` inside the paper portfolio section: the opt-in
  checkbox, the auto stake, the per-trade cap and the daily budget, one
  PATCH to the agent policy's `paper` block; the copy states the rule
  (Paper trade briefs only, one per game, inside the limits, simulated)
  and shows how many agent paper fills happened today.

## Acceptance

- [x] A user with `autoLoop` off, or without a paper portfolio, gets no
      unprompted fills; the tick says why per user.
- [x] Only Paper-trade briefs become candidates; a Monitor or Audit brief
      never does.
- [x] One position per game; games already held are skipped; the daily
      budget, the per-trade limit, the `enabled` switch and the per-run
      cap each refuse with a reason.
- [x] Every fill carries a thesis and the agent's probability for the
      paper side; every attempt writes an audit row.
- [x] Server and client tsc, eslint, prettier; paper-loop-core and
      paper-core tests pass.
- [ ] First production tick after `CRON_SECRET` is set in Actions: verify
      a fill appears in the paper portfolio with actor `agent`.

## Failure conditions

- A fill for a user who did not opt in, or with no paper portfolio.
- Any call into the real trade path, the agent wallet, or USDC.
- A fill without a thesis, or above the user's per-trade or daily limit.

## Edge cases

- No pregame game inside 36 h: nothing scanned, nothing placed.
- A candidate whose quote is not tradable at tick time (kickoff passed,
  game postponed): skipped with the quote's reason, audited as rejected.
- The user resets the paper portfolio mid-day: the new portfolio starts
  with zero spent; open-game dedup restarts with it.

## Out of scope

- Unprompted paper **sells**: positions settle on the final like every
  paper position; the loop only opens.
- Any change to the estimator, the Paper-trade decision rule, or real
  execution.

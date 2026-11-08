# Task 110 — Structured sports intelligence responses in the agent chat

Owner, 2026-11-08: `mantua_structured_responses.md` — "Improve how Ask
Mantua presents slate analysis and matchup research inside the existing
conversational interface. … This specification does not authorize changes
to forecasting models or real-trade execution."

## Task description

Slate analysis and matchup research answer the bettor's questions in
order — which games matter, who the book favours and by how much, where
Mantua agrees or disagrees and why, how trustworthy the inputs are, what
needs verifying, what to do next, and whether a real market exists — as
structured cards with a short conclusion-first prose beside them. The
estimator, the forecast ledger and real-trade execution are untouched.

### Server

- `lib/sports/slate-intelligence.ts` (pure, tested): one window of games
  and their home-side `mantua_analyze_market` reads → header (date, data
  checked, counts, Mantua markets open), bottom line, the like-for-like
  table (the reference favourite, the reference probability and Mantua's
  for the SAME team, gap, research priority), up to three matchups ranked
  by research importance (gap weighed by confidence and data completeness,
  never gap alone) with a research label, why the models disagree and
  what to verify, the other pregame games in one line each, live and
  completed games apart, a takeaway and three contextual follow-ups.
  `assessmentFor`: ≥ 20 points → Audit forecast; High → Research further;
  Medium → Monitor; Low → Pass. Never "bet".
- `lib/sports/slate-intelligence-scan.ts`: the DB walk (36 h window, the
  week when nothing is inside it; completed games from the last 14 h
  listed unanalysed).
- `lib/sports/matchup-brief.ts` (pure, tested): `brief` on every
  `mantua_analyze_market` result — market snapshot with moneyline, spread,
  total and line movement marked unavailable when the feed did not carry
  them; story; key factors each labelled confirmed / model / unverified;
  why Mantua disagrees (observed drivers apart from hypotheses, with a
  calibration note that states the thin sample and the favourite-shading
  read); what would invalidate it; confidence and data quality as separate
  fields; decision (Research further / Monitor / Paper trade / Pass) with
  the paper-trade side when that is the next step and whether a real trade
  is available.
- `agent-chat.ts`: `mantua_slate_intelligence` (forecast sink `scan` /
  `no_trade`, like the gap scan); prompt rules for structured responses
  (slate → the tool first; prose is the bottom line and the top-matchup
  reasoning under 150 words; same-team comparisons; gap ≠ edge; game
  states apart; "unavailable" never guessed; facts vs interpretation vs
  hypotheses; the assessment vocabulary; close with the follow-ups).
  Starter prompts 1 and 6 route through the slate tool. The logged-out
  analyst gets the same runner.

### Client

- `SlateCard.tsx`: summary first, the table (scrolls on narrow screens),
  the top matchups with an "Analyze this matchup" chip, other games and
  the reading notes in closed sections, live and completed games apart,
  the takeaway, follow-up chips.
- `MatchupBriefCard.tsx`: headline numbers, story and decision visible;
  market snapshot, key factors, why Mantua disagrees, invalidators and
  confidence in sections closed by default; a "Paper trade {team} ($25)"
  chip only when the decision is Paper trade, always worded as simulated.
- `ActionChips` in the chat: a chip sends its prompt through the same path
  as typing; only the latest reply is actionable. `mantua_analyze_market`
  and the slate tool now render as cards rather than pills.
- `slate-card-core.ts` (pure, tested): wire shapes, gap and tone labels,
  the chip prompts.

## Success criteria

- [x] A slate response leads with a two-to-three-sentence bottom line, a
      like-for-like table and at most three matchups ranked by research
      importance; live and completed games never enter the pregame table.
- [x] Every comparison names the same team on both sides and says when the
      reference is the sportsbook line rather than a Mantua price.
- [x] No assessment reads as "bet": Audit forecast / Research further /
      Monitor / Paper trade / Pass.
- [x] Unverified moneyline, spread, total, movement and injury details are
      marked unavailable, never invented.
- [x] Confidence and data quality are separate fields; the calibration note
      states the sample size and the known favourite-shading read.
- [x] Paper trading appears only as a simulated next step; a real trade is
      offered only when a Mantua market is open, through the existing
      confirmation protocol — no execution rule changed.
- [x] Server: tsc, eslint, prettier; slate-intelligence, matchup-brief,
      agent-sports-tools, probability-gaps tests pass. Client: tsc, eslint,
      prettier; slate-card-core and agent-cards tests pass.

## Failure conditions

- A live game's model probability ranked against a pregame book line.
- A gap described as an edge or expected profit.
- A guessed spread, total or injury detail.
- A paper-trade chip that places anything real, or any change to
  `mantua_execute_trade`'s path.

## Edge cases

- No Mantua pool open (production today): every row is a sportsbook
  reference comparison and the bottom line says nothing is executable.
- An unpriced game: listed under other games as "no verified price yet".
- Midweek with no game inside 36 h: the window widens to the week.
- Five analyses in one reply: each matchup card is compact with its
  sections closed, so the reply stays scannable.

## Out of scope

- Any change to the estimator, its weights or the shadow-model promotion
  rules; the Analyze panel's logged-out rendering (it still shows source
  pills and prose); markdown headings or tables in the prose renderer.

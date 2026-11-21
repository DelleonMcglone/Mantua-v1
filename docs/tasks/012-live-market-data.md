# Task 012 — Live prediction-market data for NFL game contracts (P1, Stage 2)

Owner brief, 2026-11-21. Branch `012-live-market-data`, cut from `main`
after the Stage 1 gate (Task 011, PR #248, D-163). D-163 approves only the
market consensus for Stage 2 (`docs/benchmarks/gate-011-2026-11-21/eligibility.json`):
models are research context only. This task adds the second half of
"the market": the prices, depth, liquidity and volume of the
prediction-market venues where an NFL game contract actually trades.

**Read-only.** No order placement, no authenticated trading endpoint, no
wallet signing, ever.

## Status

| Phase                                | State                                                     |
| ------------------------------------ | --------------------------------------------------------- |
| A. Venue research and recommendation | **Done — waiting for the owner's approval (D-164 draft)** |
| B. Adapter interface, model, mapping | Not started: needs Phase A approved                       |
| C. Live streams, storage, queries    | Not started                                               |
| D. Quality flags, coverage report    | Not started                                               |

The brief makes Phase A a gate: **no integration code is written until the
owner approves the venue list.** This branch therefore contains documents
only. The research is in [`docs/venues/`](../venues/README.md); the
decision to sign is the D-164 draft in `docs/decisions/v2-open-decisions.md`.

## Description

1. Connect to the approved venues, read-only.
2. Normalize prices, order books, liquidity and volume into one model.
3. Map each venue contract to the canonical game (Task 001's `game_id`,
   `server/src/lib/odds/`) and to the outcome its YES side represents.
4. Answer live and `as_of` queries, including the executable price for a
   given size.

Everything sits behind one venue adapter interface, so a venue added or
withdrawn later is one adapter, not a rewrite.

## Success criteria

- Approved venues stream live into the model; reconnect and resync are
  proven from recorded fixture messages.
- Every NFL game of the current week with a contract on an approved venue
  is mapped, or queued for the owner's review with a reason.
- `get_market(game_id, as_of)` and
  `get_executable_price(contract_id, side, size, as_of)` are proven on
  hand-computed books, including partial fills and thin (1–2 level) books.
- Staleness detection and the quality flags work; the daily coverage
  report runs.
- The cross-venue view shows, per game, each venue's price, spread and
  depth beside the Task 001 consensus and the Task 008 synthesis.
- No trading or authenticated endpoint is called anywhere in the code.

## Failure conditions

- Integration code before the venue approval.
- A non-plain contract (overtime wording, ties, postponement, spreads,
  totals, anything unclear) mapped automatically.
- Stale data shown as live, or any price without a timestamp.
- Any order placement or signing.
- Breaking a venue's data terms (D-139 and the per-venue pages in
  `docs/venues/`).

## Edge cases the design must cover

- One approved venue, or none, for a game.
- Several contracts for one game on one venue (winner per team, spreads,
  totals, alternate lines).
- Trading paused during the game; a venue that halts at kickoff.
- Settlement disputes or delays; postponed or cancelled games.
- Venue outages; Sunday sequence gaps under load.
- Thin books of one or two levels; an empty side.
- Different price units (dollars, cents, fixed-point strings, ticks).

## Phase B–D requirements (after approval)

**Data model.** Per contract: venue, market id, contract id, title, raw
settlement wording; prices as probabilities in [0, 1] and in native
units (best bid, best ask, mid, spread, last trade price and time); book
levels on both sides with size in contracts and in dollars; 24 h and
total volume, open interest, trade count; venue timestamp, our received
time (UTC), venue sequence number where given; status (open, paused,
closed, settled) and the settlement result.

**Mapping.** Parse the settlement wording; flag anything that is not a
plain "team X wins this game". Unclear wording goes to a review queue
with the raw text. Fixtures per venue, each with at least one tricky
wording case.

**Live data.** Websockets where available, REST snapshots as fallback and
for recovery; reconnects, sequence gaps (resync from a fresh snapshot),
out-of-order messages; staleness with a documented threshold; rate limits
respected with backoff; public data only; any key from env vars.

**Storage and queries.** Periodic book snapshots and every top-of-book
change; `get_market` with no look-ahead; `get_executable_price` walking
the book (average fill, worst price, available size, impact vs mid; fees
not applied but enough detail returned to add them); the cross-venue view.

**Data quality.** Crossed books, empty books, extreme spreads, jumps
without trades, out-of-range prices, YES + NO far from 1; a daily coverage
report (mapped games per venue, average spread, average depth within 2¢
of mid, uptime, stale incidents).

**Engineering standards (Tasks 008–011).** Tests first, from recorded
fixture messages, never a live venue; pinned dependency versions after a
health check (Node 22's built-in `WebSocket` needs no new dependency);
files under 150 lines with a purpose statement and documented params and
returns; no secrets, an `.env.example` entry for every new variable;
`docs/architecture.md` records the adapter interface, the model and the
mapping rules; lint `--max-warnings 0` and typecheck before every commit;
no TODOs or placeholders.

## Checklist

Phase A (this branch):

- [x] Read the existing venue code and decisions: D-139, D-140, D-141,
      D-148, D-149, `server/src/lib/sports/{kalshi,polymarket}.ts`,
      `server/src/lib/venues/`.
- [x] Research Kalshi, Polymarket (international and US) and Mantua's own
      Arc markets on the seven questions of the brief, from official
      sources, dated.
- [x] `docs/venues/` — one page per venue plus the comparison and
      recommendation.
- [x] Reuse inventory: what the earlier read paths give Task 012.
- [x] Polymarket US App Terms read in full
      (`docs/audits/2026-11-21-polymarket-us-terms-reading.md`), at the
      owner's request when amending D-164.
- [x] D-164 drafted (amended after that reading), pending the owner's
      sign-off.
- [ ] **Owner approves the venue list (D-164).**

Phases B–D (after approval):

- [ ] Adapter interface, data model and mapping rules in
      `docs/architecture.md`.
- [ ] Mapping fixtures per venue with a tricky wording case; review queue.
- [ ] Stream, snapshot fallback, reconnect, gap resync, staleness.
- [ ] Storage of snapshots and top-of-book changes; migration.
- [ ] `get_market`, `get_executable_price`, cross-venue view.
- [ ] Quality flags and the daily coverage report.
- [ ] `.env.example` entries; lint and typecheck clean.

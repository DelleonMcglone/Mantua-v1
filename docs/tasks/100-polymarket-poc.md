# Task 100 — Polymarket evaluation ledger, proof of concept (roadmap P1.2)

Owner, 2026-11-05: "start the P1.2 Polymarket proof of concept", after
recording in D-139 (Task 099) that an internal, non-redistributed
evaluation ledger built from Polymarket's documented public endpoints is
permitted, with six conditions. Prompt history
`docs/promptHistory/2026-11-05-polymarket-poc.md`; design decision D-140.

## Task description

One venue, read-only, behind a flag that is off by default. When
`POLYMARKET_OBSERVATIONS_ENABLED=1`, the live tick
(`routes/cron-live-sync.ts`) asks Polymarket's Gamma API for the
game-winner market of each scheduled NFL game at the two checkpoints the
shadow ledger already uses (first tick inside 24 h of kickoff, first
inside 1 h) and appends the venue's home and away prices to a new table,
`venue_observations`. Nothing reads that table on any route; nothing
prices, trades or displays from it. Code: `lib/venues/polymarket-match.ts`
(slug, team codes, outcome matching), `lib/venues/polymarket-gamma.ts`
(the read client and quote parser), `lib/venues/polymarket-plan.ts` (the
pure planner, row builder and collector), `lib/venues/polymarket-observations.ts`
(state read and recorder), `db/schema/venue-observations.ts`, migration
`0036_venue_observations.sql`.

## How each D-139 condition is met

1. **Documented endpoints, honest agent, no scraping, no key.** One GET per
   candidate game to `https://gamma-api.polymarket.com/events?slug=…`,
   `User-Agent: Mantua/1.0 (+https://mantua.ai; internal evaluation ledger;
hello@mantua.ai)`, through the shared retry / breaker / 8 s timeout. A
   venue failure is a counted miss, never a retry storm (3 attempts with
   jittered backoff, then the breaker). No API key is requested.
2. **Internal use only.** Own table; no route selects from it; the cron
   response carries counts (candidates, written, unmatched slugs, unquoted,
   failed), never a price. The public calibration surface reads
   `market_observations` and `forecasts` only, which this task does not
   touch.
3. **No redistribution.** No export, no CSV, no API; the only consumer is a
   future internal benchmark, itself a separate task.
4. **Read-only, no wallet, no orders, no Restricted-Jurisdiction use.** The
   client has no signing code and no CLOB write path. The read is a public
   market-data read, which the geoblock list the Terms incorporate does not
   restrict (it restricts opening positions).
5. **Terms date recorded.** Every row carries `terms_effective_date`
   (`POLYMARKET_TERMS_EFFECTIVE_DATE = 2026-08-11`); a new date on
   `polymarket.com/tos` means the reading is repeated and the constant moves.
6. **Clean stop and quarantine.** Unsetting the flag stops every venue
   request on the next tick. `quarantined_at` marks rows without deleting
   them (`UPDATE venue_observations SET quarantined_at = now() WHERE
quarantined_at IS NULL`), so what was held stays auditable.

## Success criteria

- [x] Pure planner: `t24` inside 24 h and `t1` inside 1 h, each once per
      game, NFL and scheduled only, never after kickoff (tests).
- [x] Slug builder: `nfl-{away}-{home}-{YYYY-MM-DD}`, US-Eastern date,
      canonical abbreviations mapped to the venue's codes (tests).
- [x] Quote parser: the moneyline market by the venue's label or the single
      two-way market naming both teams; home side found by team name in
      either order; list fields accepted as JSON strings or arrays; any
      unusable shape yields null, never a guessed number (tests).
- [x] Client: documented host, Mantua's User-Agent, no key, empty list →
      null, a stale breaker value never recorded (tests).
- [x] Recorder: one read per candidate, failures contained per game,
      counts only in the result (tests for the collector; the database
      functions mirror `shadow-elo.ts`).
- [x] Flag in `env.ts` and `.env.example`; wired into the live tick after
      the sportsbook observations, never on delayed data, errors caught.
- [x] Migration `0036`, journal entry, schema export; applied by the
      deploy's `db:migrate` build step like every migration before it.
- [x] Typecheck, lint, prettier and the full server suite pass.
- [ ] **First live run (owner's hands):** set the flag in Vercel production
      after this merges, then after the next 24 h checkpoint confirm one
      row per game in `venue_observations` and an empty `unmatched` list
      in the tick's response. Unmatched slugs mean the venue's team code
      or date convention differs from the slug builder's assumption; fix
      the alias table, not the venue.

## Failure conditions

- A venue price on any public surface — none; no route reads the table.
- A write into `market_observations` or `forecasts` — none.
- An order, a wallet, a signing key or a CLOB write — none in the code.
- A request without the named User-Agent, or with an API key — none.
- Silently inventing a price when the venue's shape is unexpected — none;
  every such case is a counted miss.
- The flag defaulting to on — no; unset and "0" are off.

## Edge cases

- Late-evening ET kickoffs are the next UTC day; the slug uses the ET date.
- Polymarket spells three teams differently from Mantua's canonical keys
  (JAC → `jax`, LA → `lar`, WAS → `was`); the alias is in one place.
- An event with spread, total and moneyline markets: the labelled
  moneyline wins; without labels, exactly one two-way market naming both
  teams qualifies, two is an ambiguity and a miss.
- Prices outside [0, 1] or non-numeric are a miss.
- The breaker serving a stale value: flagged `delayed`, dropped.
- The hourly gate: outside a game window only the :00 tick reaches the
  database, so a `t1` row can be up to an hour from kickoff; inside the
  two-hour kickoff window every five-minute tick runs.

## Out of scope

- The internal benchmark that reads this table (pairing venue quotes with
  Mantua's forecasts and the sportsbook line); its own task.
- Enabling the flag in production: the owner's call, after merge.
- A second venue, history backfill, order books or the CLOB endpoints.
- Asking Polymarket in writing (the reading's recommendation) — owner's call.

## Implementation checklist

- [x] Task document, prompt history, D-140, architecture section.
- [x] Schema, migration, journal, schema index.
- [x] Tests first for match, gamma, plan/collect; then the modules.
- [x] Env flag, `.env.example`, live-tick wiring.
- [x] `npm test`, `tsc -b --noEmit`, `eslint`, `prettier` green.
- [x] Merge; owner sets `POLYMARKET_OBSERVATIONS_ENABLED=1` in production;
      first-run check recorded here. _Verified 2026-11-07 03:00 UTC: a manual
      `live-sync` tick (workflow run 42331895615, hourly window) answered
      `leagues.nfl.venueObservations = {candidates: 0, written: 0, failed: 0,
  unmatched: [], unquoted: []}` — the field is `null` unless the flag is
      `"1"`, so the flag is live; zero candidates because no NFL game was at a
      t24/t1 checkpoint at that minute. The variable itself is a sensitive
      Vercel var (value unreadable), so this runtime read is the proof._
      _2026-11-07, first checkpoint result: `venue_observations` still has 0
      rows. The t1 checkpoint for JAC @ BAL (00:15 UTC 11-06) ran with the flag
      live and matched nothing: the slug is dated in US Eastern
      (`nfl-jax-bal-2026-11-05`) but Polymarket dates it by the UTC kickoff
      (`nfl-jax-bal-2026-11-06` exists, with a moneyline market). Night games
      all miss until `polymarketEventSlug` uses the UTC date — see the
      readiness assessment §6.1 results._

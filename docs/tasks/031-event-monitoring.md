# Task 031 — News and market-moving event monitoring (P2, Stage 2)

Owner brief, 2026-11-23. Branch `031-event-monitoring`.

## Description

The event monitor watches three streams — research findings (Task 030),
official status (Task 004's injury report and the injury feed Mantua
ingests) and the market (Task 012 books, trades and venue incidents) —
for events that matter. It merges signals about the same thing into one
event that links every source, classifies it with a severity, measures
the market's reaction, and routes it to everything it affects: Task 020
calls and waits, Task 028 previews, Task 021 theses, Task 022 positions
with their Task 024 exposure, and Task 009's information-timing flag.
Alerts are bundled, throttled and held for quiet hours by per-user
settings. Everything goes into an insert-only event log. Events never
change a model input and never place or cancel an order.

## Success criteria

- Events from all three streams are detected, deduplicated, classified
  and linked.
- Routing re-assesses calls, fires waits, invalidates previews, checks
  theses, and alerts on positions.
- Alerts are prioritized and throttled, with user settings.
- Replay recall, false alert rate and latency are reported, and live
  latency is monitored.

## Failure conditions

- Events changing model inputs or touching orders.
- The same event alerting several times without bundling.
- Missing an invalidation of an affected preview or thesis.
- Unexplained market moves not flagged.

## Decisions taken in the build

- **Thresholds are versioned data** (`docs/events/monitor-settings.json`,
  version 1, in force from 2015 so replays of earlier seasons use them):
  a 3-point mid move in 15 minutes, a spread 3 points over its median,
  depth under half its median, volume three times usual and at least 500
  contracts, a 5-minute outage guard, an unexplained-move window of 2 hours
  before to 15 minutes after, and latency targets (news and status 15
  minutes, market 10, alert 5).
- **One event per underlying thing.** News and status about the same
  player, games and status within 12 hours are one event with every
  source (ESPN's "out" and the official report's "Out" link together);
  market signals on the same contract within 30 minutes are one event. A
  later signal makes a new version of the logged event, never a new
  event.
- **Severity rules (version 1)**: S-1 quarterback status high; S-2 news or
  status on a game with an open position high; S-3 unexplained move high
  at 5 points, else medium; S-4 price move high at 8 points, else medium;
  S-5 venue issue medium with a position, else low; S-6 an unavailable
  player medium only on a game with an open Task 020 call, else low; S-7
  spread, depth and volume low. The replay showed every designation as
  medium made 724 alerts in eight weeks, so S-6 now needs an open call.
- **Routing rules (version 1)**: every open preview on the game is
  invalidated (Task 028 then lists the event as a reason it is no longer
  valid); for medium and high events, open calls are re-assessed, waits
  re-evaluated now, draft and active theses checked against their
  monitoring checklist (and invalidated if the call is now Pass), and
  position games flagged with their exposure; price and unexplained moves
  set the game's information-timing flag.
- **Recording stays behind the owner's switches.** A re-assessed call is
  recorded only when `TRADE_CALLS_RECORDING` is 1, a thesis invalidated
  only when `THESIS_RECORDING` is 1; otherwise the outcome says what would
  have been recorded.
- **Alerts**: low events are logged only; one alert per game per run; an
  event alerts once (again only if its severity rises); a medium event soon
  after an alert on the same game is bundled; quiet hours and the hourly
  limit hold medium alerts; high priority is never held. Recipients are
  the operator (in-app) and every user who saved alert settings.
- **Channels**: in-app always; phone push through the existing web-push
  dispatch (needs the VAPID secrets in the workflow); email is a setting,
  but Mantua has no email provider, so it records "unavailable".
- **A stream that cannot be read** is recorded on the run and in the
  operator's "behind" alert; the other streams carry on.
- **Production runs are the owner's switch** (`EVENT_MONITORING`), every
  ten minutes through `event-monitoring.yml`.

## Edge cases

- **News before the official status**: one event; the official report
  joins it as a new version (later confirmation) or makes a separate
  event with a different status (contradiction).
- **Events during a game**: games are watched from five hours before now.
- **A market outage looking like a price move**: an incident within five
  minutes makes it a venue issue, never a market or unexplained move.
- **Many events at once on Sunday mornings**: bundled per game per run,
  limited per hour, high priority never held.
- **An event affecting several games (a trade)**: the event keeps every
  game and routes to each.
- **Teams with no open contracts**: logged; low severity, no alert.

## Evaluation

- **Replay (status stream, run locally on nflverse data, no database):**
  1 November to 29 December. 2025: 1,315 status events on 149 games; all
  32 quarterbacks ruled out detected before kickoff (recall 1.0); 44
  alert-worthy events. 2024 (with filing times): 8 of 8 (recall 1.0);
  latency from filing to detection p50 5.1 minutes, p95 9.3 (the 10-minute
  tick). 2025's report has no filing times, so its latency is 0 by
  construction.
- **False alert rate** needs the market stream; the read-only
  `events-replay.yml` workflow replays the recorded Task 001 consensus and
  reports it.
- **Live latency** is measured on every run against the targets; a run
  over target, a stream that cannot be read, or no run for 30 minutes
  raises a high operator alert (at most once an hour).

## Checklist

- [x] Detectors for news, status, market and unexplained moves.
- [x] Deduplication, classification and severity.
- [x] Routing to calls, waits, previews, theses, positions and timing flags.
- [x] Alerts with priority, bundling, throttling, quiet hours and versioned
      per-user settings; in-app, push and email channels.
- [x] Immutable event log (migration 0055).
- [x] Replay evaluation (status stream reported here; market stream by
      workflow) and live latency monitoring.
- [x] Operator events page at `/ops/events`, desktop and phone.
- [x] Task doc and architecture notes.

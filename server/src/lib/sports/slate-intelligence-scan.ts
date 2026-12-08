/**
 * Task 110 — the thin DB walk behind `mantua_slate_intelligence`: pick the
 * window of games (36 h, or the week when nothing is inside it — the
 * probability-gaps rule), run the same home-side analysis the single-game
 * tool runs for every pregame and live game, and hand the rows to the pure
 * builder. Completed games in the last 14 h ride along unanalysed so the
 * response can list them apart from the pregame table.
 */
import { analyzeMarket, type EventRow, type SportsToolsDb } from "./agent-sports-tools.ts";
import type { ForecastSink } from "../forecast/forecast-sink.ts";
import {
  buildSlateIntelligence,
  filterByEasternKickoff,
  slateAnalysisFrom,
  type SlateGameInput,
  type SlateIntelligence,
} from "./slate-intelligence.ts";
import { parseEasternClock } from "./kickoff-context.ts";
import { matchVenues, type Venue, type VenueSet } from "./prediction-markets.ts";
import { readProductionVenues, type VenueReader } from "./venue-fetchers.ts";

const DEFAULT_WINDOW_HOURS = 36;
const WEEK_HOURS = 168;
const COMPLETED_LOOKBACK_HOURS = 14;

export function selectSlateEvents(
  all: readonly EventRow[],
  nowMs: number,
  windowHours: number | undefined,
): { events: EventRow[]; windowHours: number } {
  const from = nowMs - COMPLETED_LOOKBACK_HOURS * 3_600_000;
  const recent = all.filter((e) => e.startsAt.getTime() >= from);
  const within = (h: number) => recent.filter((e) => e.startsAt.getTime() <= nowMs + h * 3_600_000);
  const hours = Math.min(WEEK_HOURS, Math.max(1, windowHours ?? DEFAULT_WINDOW_HOURS));
  let events = within(hours);
  let window = hours;
  const upcoming = (rows: EventRow[]) =>
    rows.some((e) => e.status === "scheduled" || e.status === "in_progress");
  if (!upcoming(events) && windowHours === undefined) {
    events = within(WEEK_HOURS);
    window = WEEK_HOURS;
  }
  return {
    events: events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()),
    windowHours: window,
  };
}

export interface SlateScanInput {
  league?: unknown;
  windowHours?: unknown;
  /** Task 111 — Eastern clock bounds ("16:00", "4pm"); kickoffs outside are dropped. */
  kickoffAfter?: unknown;
  kickoffBefore?: unknown;
  /** Task 111 / 112 — add the venue's price for the same team to every row. */
  includePolymarket?: unknown;
  includeKalshi?: unknown;
}

export interface SlateScanDeps {
  /** Injected in tests; production reads the venues' public APIs, cached. */
  readVenues?: VenueReader;
  /** A team's current roster, the same reader the single-game analysis is
   *  given, so the slate and the brief check names against one roster. */
  roster?: (teamCode: string) => Promise<string[] | null>;
}

export async function scanSlateIntelligence(
  dbx: SportsToolsDb,
  input: SlateScanInput,
  now: Date = new Date(),
  sink?: ForecastSink,
  deps: SlateScanDeps = {},
): Promise<Record<string, unknown>> {
  const slug = typeof input.league === "string" ? input.league : "nfl";
  const league = (await dbx.listLeagues()).find((l) => l.slug === slug);
  if (!league) return { status: "unknown_league", league: slug };
  const windowHours =
    typeof input.windowHours === "number" && Number.isFinite(input.windowHours)
      ? input.windowHours
      : undefined;
  const kickoffAfter = parseEasternClock(input.kickoffAfter);
  const kickoffBefore = parseEasternClock(input.kickoffBefore);
  const venues: Venue[] = [
    ...(input.includePolymarket === true ? (["polymarket"] as const) : []),
    ...(input.includeKalshi === true ? (["kalshi"] as const) : []),
  ];
  const all = await dbx.listEventsForLeague(league.id, 500);
  const selected = selectSlateEvents(all, now.getTime(), windowHours);
  const window = selected.windowHours;
  const events = filterByEasternKickoff(selected.events, kickoffAfter, kickoffBefore);

  // One cached read for both venues; a venue that failed carries a note.
  const readVenues = deps.readVenues ?? readProductionVenues;
  const set: VenueSet | null = venues.length > 0 ? await readVenues(slug) : null;
  const venueOpt = (v: Venue) =>
    venues.includes(v)
      ? { requested: true, note: set?.notes[v] ?? (set && set[v] === null ? "no data" : null) }
      : undefined;

  const games: SlateGameInput[] = [];
  for (const event of events) {
    const analysable = event.status === "scheduled" || event.status === "in_progress";
    const a = analysable
      ? await analyzeMarket(
          dbx,
          { providerEventId: event.providerEventId, outcomeIndex: 0 },
          now,
          sink,
          {
            ...(set ? { venues: () => Promise.resolve(set) } : {}),
            ...(deps.roster ? { roster: deps.roster } : {}),
          },
        )
      : null;
    const m = set ? matchVenues(event, set) : null;
    games.push({
      event,
      analysis: slateAnalysisFrom(a),
      ...(m && venues.includes("polymarket") ? { polymarket: m.polymarket } : {}),
      ...(m && venues.includes("kalshi") ? { kalshi: m.kalshi } : {}),
    });
  }
  const poly = venueOpt("polymarket");
  const kalshi = venueOpt("kalshi");
  const slate: SlateIntelligence = buildSlateIntelligence(games, {
    league: slug,
    nowMs: now.getTime(),
    dataAsOf: null,
    kickoffAfter,
    kickoffBefore,
    ...(poly ? { polymarket: poly } : {}),
    ...(kalshi ? { kalshi } : {}),
  });
  return {
    status: "ok",
    windowHours: window,
    scanned: events.length,
    ...(kickoffAfter !== null || kickoffBefore !== null
      ? {
          kickoffFilterApplied: true,
          droppedByKickoffFilter: selected.events.length - events.length,
        }
      : {}),
    ...slate,
    next: `The UI renders this as the slate card (summary, like-for-like table${
      venues.length > 0
        ? ` with ${venues.map((v) => (v === "polymarket" ? "Polymarket" : "Kalshi")).join(" and ")} prices for the same team`
        : ""
    }, top matchups, live and completed games apart, takeaway, follow-ups). Write the bottom line and the reasoning for the top matchups in prose — conclusion first, under 150 words — and do not repeat the table. Quote kickoffs from the card, never converted from UTC yourself. Gaps are research priorities, not edges; say which comparisons are against the sportsbook reference${
      venues.length > 0 ? " and which against the prediction markets" : ""
    }. Where a top matchup says Research further or Audit forecast, the card offers "Research this further": that runs mantua_research_further.`,
  };
}

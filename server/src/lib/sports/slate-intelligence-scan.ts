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
  slateAnalysisFrom,
  type SlateGameInput,
  type SlateIntelligence,
} from "./slate-intelligence.ts";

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

export async function scanSlateIntelligence(
  dbx: SportsToolsDb,
  input: { league?: unknown; windowHours?: unknown },
  now: Date = new Date(),
  sink?: ForecastSink,
): Promise<Record<string, unknown>> {
  const slug = typeof input.league === "string" ? input.league : "nfl";
  const league = (await dbx.listLeagues()).find((l) => l.slug === slug);
  if (!league) return { status: "unknown_league", league: slug };
  const windowHours =
    typeof input.windowHours === "number" && Number.isFinite(input.windowHours)
      ? input.windowHours
      : undefined;
  const all = await dbx.listEventsForLeague(league.id, 500);
  const { events, windowHours: window } = selectSlateEvents(all, now.getTime(), windowHours);
  const games: SlateGameInput[] = [];
  for (const event of events) {
    const analysable = event.status === "scheduled" || event.status === "in_progress";
    const a = analysable
      ? await analyzeMarket(
          dbx,
          { providerEventId: event.providerEventId, outcomeIndex: 0 },
          now,
          sink,
        )
      : null;
    games.push({ event, analysis: slateAnalysisFrom(a) });
  }
  const slate: SlateIntelligence = buildSlateIntelligence(games, {
    league: slug,
    nowMs: now.getTime(),
    dataAsOf: null,
  });
  return {
    status: "ok",
    windowHours: window,
    scanned: events.length,
    ...slate,
    next: "The UI renders this as the slate card (summary, like-for-like table, top matchups, live and completed games apart, takeaway, follow-ups). Write the bottom line and the reasoning for the top matchups in prose — conclusion first, under 150 words — and do not repeat the table. Gaps are research priorities, not edges; say which comparisons are against the sportsbook reference.",
  };
}

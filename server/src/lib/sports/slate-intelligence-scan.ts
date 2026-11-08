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
import { fetchPolymarketNflGames, matchPolymarketGame, type PolymarketGame } from "./polymarket.ts";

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
  /** Task 111 — add Polymarket's price for the same team to every row. */
  includePolymarket?: unknown;
}

export interface SlateScanDeps {
  /** Injected in tests; production reads Polymarket's public Gamma API. */
  fetchPolymarket?: () => Promise<PolymarketGame[]>;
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
  const includePolymarket = input.includePolymarket === true;
  const all = await dbx.listEventsForLeague(league.id, 500);
  const selected = selectSlateEvents(all, now.getTime(), windowHours);
  const window = selected.windowHours;
  const events = filterByEasternKickoff(selected.events, kickoffAfter, kickoffBefore);

  let polymarket: { games: PolymarketGame[]; note: string | null } | null = null;
  if (includePolymarket) {
    try {
      const fetchGames = deps.fetchPolymarket ?? (() => fetchPolymarketNflGames(fetch, slug));
      polymarket = { games: await fetchGames(), note: null };
    } catch (err) {
      polymarket = { games: [], note: err instanceof Error ? err.message : String(err) };
    }
  }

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
    games.push({
      event,
      analysis: slateAnalysisFrom(a),
      ...(polymarket ? { polymarket: matchPolymarketGame(event, polymarket.games) } : {}),
    });
  }
  const slate: SlateIntelligence = buildSlateIntelligence(games, {
    league: slug,
    nowMs: now.getTime(),
    dataAsOf: null,
    kickoffAfter,
    kickoffBefore,
    ...(polymarket ? { polymarket: { requested: true, note: polymarket.note } } : {}),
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
      polymarket ? " with Polymarket's price for the same team" : ""
    }, top matchups, live and completed games apart, takeaway, follow-ups). Write the bottom line and the reasoning for the top matchups in prose — conclusion first, under 150 words — and do not repeat the table. Quote kickoffs from the card, never converted from UTC yourself. Gaps are research priorities, not edges; say which comparisons are against the sportsbook reference${
      polymarket ? " and which against Polymarket" : ""
    }.`,
  };
}

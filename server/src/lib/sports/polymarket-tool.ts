/**
 * Task 111 — `mantua_polymarket_prices`: the free Polymarket read for a
 * window of Mantua's games, matched game by game, with the sportsbook
 * reference line from Mantua's own feed beside it for the SAME team.
 *
 * This answers "what does Polymarket say about the late games" without a
 * forecast; the slate tool's `includePolymarket` answers "compare the slate
 * against Polymarket" with Mantua's estimate in the same table.
 */
import type { EventRow, SportsToolsDb } from "./agent-sports-tools.ts";
import { parseEasternClock } from "./kickoff-context.ts";
import {
  fetchPolymarketNflGames,
  matchPolymarketGame,
  nicknameOf,
  POLYMARKET_NOTES,
  polymarketRowFor,
  type PolymarketGame,
  type PolymarketPriceRow,
} from "./polymarket.ts";
import { filterByEasternKickoff, kickoffFilterLabel } from "./slate-intelligence.ts";
import { selectSlateEvents } from "./slate-intelligence-scan.ts";

export interface PolymarketPricesInput {
  league?: unknown;
  windowHours?: unknown;
  kickoffAfter?: unknown;
  kickoffBefore?: unknown;
  /** A team name or nickname; keeps only that team's game. */
  team?: unknown;
}

function teamMatches(e: EventRow, team: string): boolean {
  const t = team.trim().toLowerCase();
  if (!t) return true;
  return [e.homeTeam, e.awayTeam].some(
    (n) => n.toLowerCase().includes(t) || nicknameOf(n) === t || nicknameOf(n) === nicknameOf(t),
  );
}

export async function polymarketPrices(
  dbx: SportsToolsDb,
  input: PolymarketPricesInput,
  now: Date = new Date(),
  fetchGames: (league: string) => Promise<PolymarketGame[]> = (league) =>
    fetchPolymarketNflGames(fetch, league),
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
  const team = typeof input.team === "string" ? input.team : "";

  const all = await dbx.listEventsForLeague(league.id, 500);
  const selected = selectSlateEvents(all, now.getTime(), windowHours);
  const events = filterByEasternKickoff(selected.events, kickoffAfter, kickoffBefore).filter((e) =>
    teamMatches(e, team),
  );

  let games: PolymarketGame[];
  try {
    games = await fetchGames(slug);
  } catch (err) {
    return {
      status: "unavailable",
      source: "Polymarket Gamma API",
      note: `Polymarket could not be read: ${err instanceof Error ? err.message : String(err)}. Say the Polymarket comparison is unavailable; do not estimate its prices and do not search the paid marketplace for them.`,
    };
  }

  const rows: PolymarketPriceRow[] = [];
  const unmatched: string[] = [];
  for (const e of events) {
    const g = matchPolymarketGame(e, games);
    if (g) rows.push(polymarketRowFor(e, g, now.getTime()));
    else unmatched.push(`${e.awayTeam} @ ${e.homeTeam}`);
  }
  return {
    status: "ok",
    source: "Polymarket Gamma API (public, no payment)",
    dataCheckedAt: now.toISOString(),
    league: slug,
    windowHours: selected.windowHours,
    kickoffFilter: kickoffFilterLabel(kickoffAfter, kickoffBefore),
    ...(team ? { team } : {}),
    matched: rows.length,
    games: rows,
    unmatched,
    notes: [
      ...POLYMARKET_NOTES,
      "Book = the sportsbook reference line Mantua's feed carried for the same team; gap vs book = Polymarket − book, in points.",
    ],
    next: "The UI renders this as the Polymarket card. In prose: which games Polymarket prices most differently from the sportsbook reference, which are already in play there (shown, not compared), and that none of it is an executable Mantua price. For Mantua's own estimate beside these, call mantua_slate_intelligence with includePolymarket: true, or mantua_analyze_market for one game.",
  };
}

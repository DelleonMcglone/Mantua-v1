/**
 * Task 111 / 112 — `mantua_prediction_market_prices`: the free Polymarket
 * and Kalshi read for a window of Mantua's games, matched game by game,
 * with the sportsbook reference line from Mantua's own feed beside both
 * for the SAME team.
 *
 * This answers "what do Polymarket and Kalshi say about the late games"
 * without a forecast; the slate tool's `includePolymarket` /
 * `includeKalshi` answer "compare the slate against them" with Mantua's
 * estimate in the same table.
 */
import type { EventRow, SportsToolsDb } from "./agent-sports-tools.ts";
import { parseEasternClock } from "./kickoff-context.ts";
import {
  matchVenues,
  nicknameOf,
  PREDICTION_MARKET_NOTES,
  predictionMarketRowFor,
  VENUE_LABEL,
  type PredictionMarketRow,
  type Venue,
  type VenueSet,
} from "./prediction-markets.ts";
import { filterByEasternKickoff, kickoffFilterLabel } from "./slate-intelligence.ts";
import { selectSlateEvents } from "./slate-intelligence-scan.ts";
import { ALL_VENUES, readProductionVenues, type VenueReader } from "./venue-fetchers.ts";

export interface PredictionMarketPricesInput {
  league?: unknown;
  windowHours?: unknown;
  kickoffAfter?: unknown;
  kickoffBefore?: unknown;
  /** A team name or nickname; keeps only that team's game. */
  team?: unknown;
  /** Which venues to read; default both. */
  venues?: unknown;
}

function teamMatches(e: EventRow, team: string): boolean {
  const t = team.trim().toLowerCase();
  if (!t) return true;
  return [e.homeTeam, e.awayTeam].some(
    (n) => n.toLowerCase().includes(t) || nicknameOf(n) === t || nicknameOf(n) === nicknameOf(t),
  );
}

export function parseVenues(v: unknown): Venue[] {
  if (!Array.isArray(v)) return [...ALL_VENUES];
  const picked = v.filter(
    (x): x is Venue => typeof x === "string" && (ALL_VENUES as readonly string[]).includes(x),
  );
  return picked.length > 0 ? picked : [...ALL_VENUES];
}

export async function predictionMarketPrices(
  dbx: SportsToolsDb,
  input: PredictionMarketPricesInput,
  now: Date = new Date(),
  readVenues: VenueReader = readProductionVenues,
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
  const venues = parseVenues(input.venues);

  const all = await dbx.listEventsForLeague(league.id, 500);
  const selected = selectSlateEvents(all, now.getTime(), windowHours);
  const events = filterByEasternKickoff(selected.events, kickoffAfter, kickoffBefore).filter((e) =>
    teamMatches(e, team),
  );

  const full: VenueSet = await readVenues(slug);
  const set: VenueSet = {
    polymarket: venues.includes("polymarket") ? full.polymarket : null,
    kalshi: venues.includes("kalshi") ? full.kalshi : null,
    notes: Object.fromEntries(
      Object.entries(full.notes).filter(([v]) => venues.includes(v as Venue)),
    ),
  };
  const allDown = venues.every((v) => set[v] === null);
  if (allDown) {
    return {
      status: "unavailable",
      source: venues.map((v) => VENUE_LABEL[v]).join(" and "),
      venueNotes: set.notes,
      note: `The prediction markets could not be read (${Object.values(set.notes).join("; ")}). Say the comparison is unavailable; do not estimate their prices and do not search the paid marketplace for them.`,
    };
  }

  const rows: PredictionMarketRow[] = [];
  const unmatched: string[] = [];
  for (const e of events) {
    const row = predictionMarketRowFor(e, matchVenues(e, set), now.getTime());
    if (row) rows.push(row);
    else unmatched.push(`${e.awayTeam} @ ${e.homeTeam}`);
  }
  return {
    status: "ok",
    source: `${venues.map((v) => VENUE_LABEL[v]).join(" and ")} (public APIs, no payment)`,
    dataCheckedAt: now.toISOString(),
    league: slug,
    windowHours: selected.windowHours,
    kickoffFilter: kickoffFilterLabel(kickoffAfter, kickoffBefore),
    ...(team ? { team } : {}),
    venues,
    venueNotes: set.notes,
    matched: rows.length,
    games: rows,
    unmatched,
    notes: [
      ...PREDICTION_MARKET_NOTES,
      "Book = the sportsbook reference line Mantua's feed carried for the same team; gap vs book = venue − book, in points.",
    ],
    next: "The UI renders this as the prediction-markets card. In prose: where Polymarket and Kalshi disagree with each other or with the sportsbook reference, which games are already in play there (shown, not compared), and that none of it is an executable Mantua price. For Mantua's own estimate beside these, call mantua_slate_intelligence with includePolymarket / includeKalshi, or mantua_analyze_market for one game.",
  };
}

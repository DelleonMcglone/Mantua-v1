/**
 * Task 116 — cross-platform pricing from `mantua_prediction_market_prices`:
 * one row per game with a quote per source, all for the same team
 * (`mantua_compare_platforms` is adapter-platforms.ts).
 *
 * Like with like: a finished or postponed game is not priced; a game in
 * play shows only in-play venue prices, never the pregame sportsbook line;
 * a row whose quotes are in different states is listed but not drawn on
 * one axis. A venue that was not asked for is left out; one that could not
 * be read is "unavailable"; one with no market says so. None of it is a
 * price a Mantua trade fills at.
 */
import { venueGap } from "./adapter-venue-gap.ts";
import { arr, bps, iso, ok, rec, str } from "./guards.ts";
import type {
  Adapter,
  Phase,
  VenueComparison,
  VenueQuote,
  VenueRow,
  Visualization,
} from "./visualization-types.ts";

/** Most games one pricing chart shows. */
export const MAX_VENUE_ROWS = 8;

const PHASES: readonly Phase[] = ["pregame", "live", "final", "postponed"];
/** A game phase the tools use, or null. */
export const phaseOf = (v: unknown): Phase | null => PHASES.find((p) => p === v) ?? null;

/** True when every priced quote is in the same state: all pregame, or all in play. */
export const sameState = (quotes: readonly VenueQuote[]): boolean =>
  new Set(quotes.filter((q) => q.bps !== null).map((q) => q.live)).size <= 1;

const VENUES = [
  ["polymarket", "Polymarket"],
  ["kalshi", "Kalshi"],
] as const;

function venueQuote(
  kind: "polymarket" | "kalshi",
  label: string,
  raw: unknown,
  unread: boolean,
): VenueQuote {
  const q = rec(raw);
  const price = bps(q?.["bps"]);
  return {
    sourceKind: kind,
    label,
    bps: price,
    quoteType: "mid price",
    asOf: iso(q?.["updatedAt"]),
    live: q?.["live"] === true,
    executable: false,
    note: price !== null ? null : unread ? "unavailable: could not be read" : "no market found",
  };
}

/** `mantua_prediction_market_prices` → pricing rows, and the venues' own gap. */
export const predictionMarketsAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const asked = arr(data["venues"]).map(str);
  const requested = VENUES.filter(([kind]) => asked.length === 0 || asked.includes(kind));
  const unread = rec(data["venueNotes"]) ?? {};
  const games = arr(data["games"]).flatMap((raw) => {
    const g = rec(raw);
    const id = str(g?.["providerEventId"]);
    const outcome = str(g?.["favorite"]);
    const phase = phaseOf(g?.["phase"]);
    return g && id && outcome && (phase === "pregame" || phase === "live")
      ? [{ g, id, outcome, phase, matchup: str(g["matchup"]) ?? outcome }]
      : [];
  });
  // Upcoming games first: a game in play never crowds one out.
  const ordered = [...games].sort(
    (a, b) => Number(a.phase === "live") - Number(b.phase === "live"),
  );
  const priced = ordered.flatMap(({ g, id, outcome, phase, matchup }): VenueRow[] => {
    const book = bps(g["bookBps"]);
    const quotes: VenueQuote[] = [
      // The sportsbook line is a pregame line: it is not set beside in-play prices.
      ...(phase === "pregame"
        ? [
            {
              sourceKind: "sportsbook" as const,
              label: "Sportsbook line",
              bps: book,
              quoteType: "vig-removed pregame line",
              asOf: null,
              live: false,
              executable: false,
              note: book === null ? "unavailable" : null,
            },
          ]
        : []),
      ...requested.map(([kind, label]) =>
        venueQuote(kind, label, g[kind], str(unread[kind]) !== null),
      ),
    ];
    if (quotes.every((q) => q.bps === null)) return [];
    return [{ id, matchup, outcome, phase, quotes, sameState: sameState(quotes) }];
  });
  const rows = priced.slice(0, MAX_VENUE_ROWS);
  const asOf = iso(data["dataCheckedAt"]);
  const out: Visualization[] = [];
  if (rows.length > 0) {
    const pricing: VenueComparison = {
      kind: "venue_comparison",
      id: `venue_comparison:prediction_markets:${rows
        .map((r) => r.id)
        .sort()
        .join(",")}`,
      title: "The same team, priced on each platform",
      rows,
      source: "Polymarket and Kalshi public prices; sportsbook line from Mantua's feed",
      asOf,
      notes: [
        "References for comparison. None of these is a price a Mantua trade fills at.",
        "An in-play price is never set beside a pregame line.",
        ...(priced.length > rows.length
          ? [`${String(rows.length)} of ${String(priced.length)} games, upcoming first.`]
          : []),
      ],
    };
    out.push(pricing);
  }
  return [...out, ...venueGap(games, asOf)];
};

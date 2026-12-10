/**
 * Task 116 — `mantua_compare_platforms` as pricing rows: the same team on
 * Mantua, Polymarket and Kalshi with each quote's type, time and fee rule.
 * Only Mantua's pool price can fill on Mantua, and only before kickoff; a
 * platform with no market or an unreadable one keeps its place with no
 * price. Quotes in different states are listed but share no axis.
 */
import { arr, bps, iso, ok, rec, str } from "./guards.ts";
import { MAX_VENUE_ROWS, phaseOf, sameState } from "./adapter-venues.ts";
import type { Adapter, SourceKind, VenueQuote, VenueRow } from "./visualization-types.ts";

const PLATFORM: Partial<Record<string, SourceKind>> = {
  mantua: "mantua_market",
  polymarket: "polymarket",
  kalshi: "kalshi",
};

/** `mantua_compare_platforms` → pricing rows with quote type, time and fee rule. */
export const comparePlatformsAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const rows = arr(data["results"])
    .slice(0, MAX_VENUE_ROWS)
    .flatMap((raw): VenueRow[] => {
      const g = rec(raw);
      const id = str(g?.["providerEventId"]);
      const outcome = str(g?.["team"]);
      if (!g || !id || !outcome) return [];
      const phase = phaseOf(g["phase"]);
      const quotes = arr(g["platforms"]).flatMap((p): VenueQuote[] => {
        const m = rec(p);
        const kind = PLATFORM[str(m?.["platform"]) ?? ""];
        const label = str(m?.["label"]);
        if (!m || !kind || !label) return [];
        const status = str(m["status"]);
        const fee = rec(m["fee"]);
        const rule = str(fee?.["rule"]);
        const price = status === "ok" ? bps(m["priceBps"]) : null;
        const live = m["live"] === true;
        return [
          {
            sourceKind: kind,
            label,
            bps: price,
            quoteType: str(m["priceBasis"]) ?? "quoted price",
            asOf: iso(m["priceAsOf"]),
            live,
            // A Mantua price fills a trade only when it was read and the game has not started.
            executable: kind === "mantua_market" && price !== null && phase === "pregame" && !live,
            note:
              status === "no_market"
                ? "no market found"
                : price === null
                  ? "unavailable"
                  : rule
                    ? `Fee: ${rule}${fee?.["ratesConfirmed"] === false ? " (rates not confirmed first-hand)" : ""}`
                    : null,
          },
        ];
      });
      if (quotes.every((q) => q.bps === null)) return [];
      return [
        {
          id: `${id}:${outcome}`,
          matchup: str(g["matchup"]) ?? outcome,
          outcome,
          phase,
          quotes,
          sameState: sameState(quotes),
        },
      ];
    });
  if (rows.length === 0) return [];
  return [
    {
      kind: "venue_comparison",
      id: `venue_comparison:platforms:${rows.map((r) => r.id).join(",")}`,
      title: "Where this game trades, and at what price",
      rows,
      source: "Mantua, Polymarket and Kalshi",
      asOf: iso(data["checkedAt"]),
      notes: [
        "Only an open Mantua market's price fills on Mantua, and only before kickoff; the others are what each platform quoted when read.",
      ],
    },
  ];
};

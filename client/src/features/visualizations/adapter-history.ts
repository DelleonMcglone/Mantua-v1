/**
 * Task 116 — probability over time, from observed points only:
 * `get_market_history` (Mantua's pool price, as recorded) and the history
 * summary inside `mantua_compare_platforms` (each platform's first and last
 * observation, with a link to every point on the comparison page).
 *
 * No anchor is added, no point is repeated and nothing is extended to
 * "now": a lone observation is one point. `get_market_history` names a
 * market id, not a team, so the outcome comes from another read of the
 * same turn (one that arrived before it, so the title never changes
 * later), and is left unnamed when none names it. These are recorded
 * prices: nothing here says a trade fills at them now.
 */
import { arr, count, fraction, iso, ok, rec, str } from "./guards.ts";
import type {
  Adapter,
  AdapterContext,
  HistoryPoint,
  HistorySeries,
  SourceKind,
} from "./visualization-types.ts";

/** The team a market id prices, from an analysis or a game read in the same turn. */
export function outcomeOfMarket(ctx: AdapterContext, marketId: string): string | null {
  for (const step of ctx.steps) {
    const d = rec(step.data);
    if (!d) continue;
    if (str(rec(d["market"])?.["marketId"]) === marketId) {
      const team = str(d["team"]);
      if (team) return team;
    }
    for (const m of arr(d["markets"])) {
      const market = rec(m);
      const label = str(market?.["outcomeLabel"]);
      if (str(market?.["marketId"]) === marketId && label) return label.replace(/ to win$/, "");
    }
  }
  return null;
}

/** `get_market_history` → Mantua's pool price, every captured point. */
export const marketHistoryAdapter: Adapter = (data, ctx) => {
  if (!ok(data)) return [];
  const marketId = str(data["marketId"]);
  const points = arr(data["points"])
    .flatMap((raw): HistoryPoint[] => {
      const p = rec(raw);
      const t = iso(p?.["capturedAt"]);
      const price = fraction(p?.["impliedProbability"]);
      return t !== null && price !== null ? [{ t, price }] : [];
    })
    .sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  if (!marketId || points.length === 0) return [];
  const outcome = outcomeOfMarket(ctx, marketId);
  return [
    {
      kind: "probability_history",
      id: `probability_history:market:${marketId}`,
      title: outcome ? `${outcome} to win: Mantua market price` : "Mantua market price",
      outcome,
      series: [
        {
          key: "mantua_market",
          label: "Mantua market price",
          mantuaPool: true,
          points,
          observations: points.length,
        },
      ],
      link: null,
      source: "Mantua pool price captures in this read",
      asOf: points.at(-1)?.t ?? null,
      notes: outcome ? [] : ["This read names the market, not the team it prices."],
    },
  ];
};

const PLATFORM: Partial<Record<string, SourceKind>> = {
  mantua: "mantua_market",
  polymarket: "polymarket",
  kalshi: "kalshi",
};

/** The `history` block of `mantua_compare_platforms` → first and last observation per platform. */
export const platformHistoryAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const h = rec(data["history"]);
  const outcome = str(h?.["team"]);
  if (!h || !outcome) return [];
  const series = arr(h["series"]).flatMap((raw): HistorySeries[] => {
    const s = rec(raw);
    const key = PLATFORM[str(s?.["platform"]) ?? ""];
    const observations = count(s?.["points"]);
    const to = iso(s?.["to"]);
    const last = fraction(s?.["lastPrice"]);
    if (!s || s["status"] !== "ok" || !key || !observations || !to || last === null) return [];
    const from = iso(s["from"]);
    const first = fraction(s["firstPrice"]);
    const points: HistoryPoint[] =
      observations > 1 && from !== null && first !== null && from !== to
        ? [
            { t: from, price: first },
            { t: to, price: last },
          ]
        : [{ t: to, price: last }];
    return [
      {
        key,
        label: str(s["label"]) ?? key,
        mantuaPool: key === "mantua_market",
        points,
        observations,
      },
    ];
  });
  if (series.length === 0) return [];
  const path = str(data["comparePath"]);
  return [
    {
      kind: "probability_history",
      id: `probability_history:platforms:${str(h["game"]) ?? ""}:${outcome}`,
      title: `${outcome} to win: price on each platform`,
      outcome,
      series,
      // Same-site paths only: "//host" and "/\\host" are another site, and a
      // browser drops tabs and newlines, so no whitespace or backslash at all.
      link:
        path && /^\/(?![/\\])[^\s\\]*$/.test(path)
          ? { label: "Every point, on the comparison page", path }
          : null,
      source: "Mantua, Polymarket and Kalshi price history",
      asOf:
        series
          .map((s) => s.points.at(-1)?.t ?? "")
          .sort()
          .at(-1) ?? null,
      notes: [
        "The first and the last observation of each platform; the points between are on the comparison page.",
      ],
    },
  ];
};

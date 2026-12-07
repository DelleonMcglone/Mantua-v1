/**
 * Beta iteration 5 — the Mantua score on a game: one model's probability
 * and its gap to the price on screen, shown as the edge. The calculation is
 * the same for every game: Mantua's probability minus the market's for the
 * same team, in percentage points. Pure: no React, no `@/` imports.
 */

/** What the server says about the score (`GET /api/markets/scores`). */
export interface ScoresResponse {
  status: "on" | "off";
  model?: string;
  method?: string;
  note?: string;
  scores: { providerEventId: string; homeBps: number; computedAt: string }[];
}

export interface ScoreLine {
  /** The side the line is about: the one Mantua rates above the price. */
  side: 0 | 1;
  /** "64.1%" — Mantua's probability for that side. */
  probability: string;
  /** "+3.3" / "0.0", or null when there is no market price to compare with. */
  edge: string | null;
  edgePoints: number | null;
}

/** "+3.3" / "−5.8" / "0.0". */
export function edgeLabel(points: number): string {
  if (points === 0) return "0.0";
  return `${points > 0 ? "+" : "−"}${Math.abs(points).toFixed(1)}`;
}

/** Mantua − market for one side, in points to one decimal. */
export function edgePoints(mantuaBps: number, marketBps: number): number {
  return Math.round((mantuaBps - marketBps) / 10) / 10;
}

/**
 * The single line a game shows. It names the team Mantua rates above the
 * market price (the side with the positive edge); with no price it names
 * the team Mantua favours and gives no edge.
 *
 * @param scoreHomeBps Mantua's home-win probability, bps
 * @param marketHomeBps the price on screen for the home team, bps
 */
export function scoreLine(scoreHomeBps: number, marketHomeBps: number | undefined): ScoreLine {
  const hasMarket = typeof marketHomeBps === "number" && Number.isFinite(marketHomeBps);
  const homeEdge = hasMarket ? edgePoints(scoreHomeBps, marketHomeBps) : null;
  const side: 0 | 1 = homeEdge === null ? (scoreHomeBps >= 5000 ? 0 : 1) : homeEdge >= 0 ? 0 : 1;
  const bps = side === 0 ? scoreHomeBps : 10_000 - scoreHomeBps;
  const points = homeEdge === null ? null : Math.abs(homeEdge);
  return {
    side,
    probability: `${(bps / 100).toFixed(1)}%`,
    edge: points === null ? null : edgeLabel(points),
    edgePoints: points,
  };
}

/** Index the response by game. Empty while the score is off. */
export function scoresByEvent(res: ScoresResponse | null): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  if (res?.status !== "on") return out;
  for (const s of res.scores) {
    if (Number.isFinite(s.homeBps) && s.homeBps > 0 && s.homeBps < 10_000)
      out.set(s.providerEventId, s.homeBps);
  }
  return out;
}

export const EDGE_TOOLTIP =
  "Mantua's model probability minus the market price for the same team, in percentage points. Calculated the same way for every game. A difference between a model and a price, not a guarantee.";

/**
 * The score beside each platform's price for the same team (the comparison
 * page): Mantua − that platform's price, in points. A platform in play or
 * without a price is left out: the score is a pregame forecast.
 */
export function platformEdges(
  scoreSideBps: number,
  platforms: readonly { label: string; priceBps: number | null; live: boolean }[],
): { label: string; edge: string }[] {
  return platforms
    .filter((p): p is { label: string; priceBps: number; live: boolean } => {
      return p.priceBps !== null && !p.live;
    })
    .map((p) => ({ label: p.label, edge: edgeLabel(edgePoints(scoreSideBps, p.priceBps)) }));
}

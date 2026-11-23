/**
 * Task 031 — unexplained market moves: a price move of at least
 * `priceJump` on a game with no news or status signal published from
 * `unexplainedWindowBeforeMinutes` before the move to
 * `unexplainedWindowAfterMinutes` after it. It is flagged: "the market may
 * know something Mantua doesn't". A move during a venue incident is a
 * venue issue, never unexplained. Pure.
 */

import type { MonitorSettings } from "./settings.ts";
import type { Signal } from "./types.ts";

export const UNEXPLAINED_NOTE = "the market may know something Mantua doesn't";

/**
 * @param market this run's market signals
 * @param info news and status signals: this run's and those already logged
 * @param s the monitor settings
 * @returns an unexplained-move signal for each price move nothing explains
 */
export function unexplainedSignals(
  market: readonly Signal[],
  info: readonly Signal[],
  s: MonitorSettings,
): Signal[] {
  const before = s.unexplainedWindowBeforeMinutes * 60_000;
  const after = s.unexplainedWindowAfterMinutes * 60_000;
  return market
    .filter((m) => m.type === "market_move" && m.measure === "price")
    .filter((m) => Math.abs(m.magnitude ?? 0) >= s.priceJump)
    .filter(
      (m) =>
        !info.some(
          (i) =>
            (i.stream === "news" || i.stream === "status") &&
            i.entities.gameIds.some((g) => m.entities.gameIds.includes(g)) &&
            i.publishedMs >= m.eventMs - before &&
            i.publishedMs <= m.eventMs + after,
        ),
    )
    .map((m) => ({
      ...m,
      type: "unexplained_move" as const,
      detail: `${m.detail}; no matching news or status: ${UNEXPLAINED_NOTE}`,
    }));
}

/**
 * Task 071 (MX-003) — the live glance, pure: for every game in progress,
 * the score, both prices, and what the user holds in it — contracts,
 * the side's price now, value, P&L — with the one-tap exit attached. Games
 * the user holds come first. Pure; rendered by `LiveGlance.tsx`.
 */
import type { MarketPositionRow } from "../../portfolio/portfolio-core.ts";
import { closePositionDetail, type ClosePositionDetail } from "../market-trade-core.ts";
import { hasDrawMarket, sideName, sidePriceBps, sideShort } from "../side-price.ts";
import type { Side } from "../trade-ticket-core.ts";
import type { SlateEvent } from "../use-slate.ts";

export interface GlancePosition {
  /** 0 = home, 1 = away, 2 = the Draw — the side the user is long. */
  side: Side;
  team: string;
  abbreviation: string;
  contracts: number;
  valueUsd: number;
  pnlUsd: number | null;
  priceCents: number | null;
  close: ClosePositionDetail | null;
}

export interface GlanceRow {
  eventId: string;
  event: SlateEvent;
  /** "KC 14 · LV 10", or null before the feed carries a score. */
  score: string | null;
  /** `draw` only on a game with a Draw market (D-183). */
  priceCents: { home: number | null; away: number | null; draw?: number | null };
  /** A game with a Draw market: home side first, and a Draw price. */
  threeWay: boolean;
  positions: GlancePosition[];
}

export function sideCents(homeWinProbabilityBps: number | undefined, side: 0 | 1): number | null {
  if (typeof homeWinProbabilityBps !== "number") return null;
  const bps = side === 0 ? homeWinProbabilityBps : 10_000 - homeWinProbabilityBps;
  return Math.round(bps / 100);
}

/** A side's price in cents from the game's own prices (D-183): each
 *  side's pool on a game that has them, else the home line. */
function priceOf(event: SlateEvent, side: Side): number | null {
  const bps = sidePriceBps(event, side);
  return typeof bps === "number" ? Math.round(bps / 100) : null;
}

/**
 * The side a position row is long: YES on the market's outcome, NO on the
 * other. On a game with three outcomes a NO is long two of them, so it has
 * no one side: null, and the glance leaves it out.
 */
export function positionSide(
  row: Pick<MarketPositionRow, "side" | "outcomeIndex">,
  threeWay = false,
): Side | null {
  const yesSide: Side = row.outcomeIndex === 2 ? 2 : row.outcomeIndex === 1 ? 1 : 0;
  if (row.side === "yes") return yesSide;
  if (threeWay || yesSide === 2) return null;
  return yesSide === 0 ? 1 : 0;
}

export function glanceRows(
  events: readonly SlateEvent[],
  positions: readonly MarketPositionRow[] | null,
): GlanceRow[] {
  const held = new Map<string, MarketPositionRow[]>();
  for (const p of positions ?? []) {
    if (!p.providerEventId || Number(p.balance) <= 0) continue;
    held.set(p.providerEventId, [...(held.get(p.providerEventId) ?? []), p]);
  }
  const rows = events
    .filter((e) => e.status === "in_progress")
    .map((event): GlanceRow => {
      const threeWay = hasDrawMarket(event);
      const away = `${event.away.abbreviation} ${String(event.awayScore)}`;
      const home = `${event.home.abbreviation} ${String(event.homeScore)}`;
      const score =
        typeof event.awayScore === "number" && typeof event.homeScore === "number"
          ? threeWay
            ? `${home} · ${away}`
            : `${away} · ${home}`
          : null;
      const glancePositions = (held.get(event.providerEventId) ?? []).flatMap(
        (row): GlancePosition[] => {
          const side = positionSide(row, threeWay);
          if (side === null) return [];
          return [
            {
              side,
              team: sideName(event, side),
              abbreviation: sideShort(event, side),
              contracts: Number(row.balance) / 1e6,
              valueUsd: Number(row.valueRaw) / 1e6,
              pnlUsd: row.pnlRaw === null ? null : Number(row.pnlRaw) / 1e6,
              priceCents: priceOf(event, side),
              close: closePositionDetail(row),
            },
          ];
        },
      );
      return {
        eventId: event.providerEventId,
        event,
        score,
        priceCents: {
          home: priceOf(event, 0),
          away: priceOf(event, 1),
          ...(threeWay ? { draw: priceOf(event, 2) } : {}),
        },
        threeWay,
        positions: glancePositions,
      };
    });
  return rows.sort(
    (a, b) =>
      Number(b.positions.length > 0) - Number(a.positions.length > 0) ||
      a.event.startsAt - b.event.startsAt,
  );
}

export const usd = (n: number): string =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

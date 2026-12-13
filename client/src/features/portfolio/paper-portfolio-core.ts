import type { PaperPositionWire } from "./use-paper-portfolio.ts";

/**
 * Task 109 (D-145) — pure shaping for the paper portfolio section: the
 * headline tiles and the per-position lines. Kept free of React so the
 * sign and label rules are unit-tested.
 */

export const signedUsd = (n: number): string => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toFixed(2)}`;
export const usd = (n: number): string => `$${n.toFixed(2)}`;

export interface PaperTile {
  label: string;
  value: string;
  tone: "neutral" | "up" | "down";
}

export function paperTiles(a: {
  startingUsdc: number;
  cashUsdc: number;
  equityUsdc: number;
  realizedPnlUsdc: number;
  unrealizedPnlUsdc: number;
  returnPct: number;
  winRate: number | null;
  wins: number;
  losses: number;
  voided: number;
  maxDrawdownUsdc: number;
}): PaperTile[] {
  const tone = (n: number): PaperTile["tone"] => (n > 0 ? "up" : n < 0 ? "down" : "neutral");
  return [
    { label: "Started with", value: usd(a.startingUsdc), tone: "neutral" },
    { label: "Paper cash", value: usd(a.cashUsdc), tone: "neutral" },
    {
      label: "Equity",
      value: `${usd(a.equityUsdc)} (${a.returnPct >= 0 ? "+" : ""}${a.returnPct.toFixed(1)}%)`,
      tone: tone(a.returnPct),
    },
    {
      label: "Realized (simulated)",
      value: signedUsd(a.realizedPnlUsdc),
      tone: tone(a.realizedPnlUsdc),
    },
    {
      label: "Open P&L (simulated)",
      value: signedUsd(a.unrealizedPnlUsdc),
      tone: tone(a.unrealizedPnlUsdc),
    },
    {
      label: "Record",
      value:
        a.winRate === null
          ? "nothing settled yet"
          : `${String(a.wins)}-${String(a.losses)}${a.voided ? ` · ${String(a.voided)} void` : ""} · ${a.winRate.toFixed(0)}%`,
      tone: "neutral",
    },
    {
      label: "Max drawdown",
      value: usd(a.maxDrawdownUsdc),
      tone: a.maxDrawdownUsdc > 0 ? "down" : "neutral",
    },
  ];
}

export function positionStatusLine(p: PaperPositionWire): string {
  if (p.status === "open") {
    const entry = p.entryPriceBps === null ? "" : `entry ${(p.entryPriceBps / 100).toFixed(1)}¢`;
    const mark =
      p.markBps === null
        ? "unmarked"
        : `mark ${(p.markBps / 100).toFixed(1)}¢ (${
            p.markSource === "pool"
              ? "pool"
              : p.markSource === "venue"
                ? p.referenceSource === "kalshi"
                  ? "Kalshi"
                  : "Polymarket"
                : "line"
          })`;
    return [entry, mark].filter(Boolean).join(" · ");
  }
  if (p.status === "voided") return `void · ${signedUsd(p.realizedPnlUsdc)}`;
  if (p.status === "settled") return `${p.won ? "won" : "lost"} · ${signedUsd(p.realizedPnlUsdc)}`;
  return `closed · ${signedUsd(p.realizedPnlUsdc)}`;
}

export function splitPositions(rows: readonly PaperPositionWire[]): {
  open: PaperPositionWire[];
  done: PaperPositionWire[];
} {
  return {
    open: rows.filter((r) => r.status === "open" && r.contracts > 0),
    done: rows.filter((r) => !(r.status === "open" && r.contracts > 0)),
  };
}

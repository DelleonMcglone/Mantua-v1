import { usd } from "@/lib/format.ts";
import { VizFrame, Marker } from "./VizFrame.tsx";
import type { PortfolioExposure } from "./visualization-types-p1.ts";

const share = (x: number): string => `${String(Math.round(x * 100))}%`;
const signedUsd = (n: number): string => `${n > 0 ? "+" : n < 0 ? "−" : ""}${usd(Math.abs(n))}`;

/**
 * Task 118 — open positions by current value. The chart says first
 * whether the money is real or simulated, then lists each position with
 * its value, its share and its P&L. A position without a price says
 * "unpriced" and has no bar. The summary lines are arithmetic on the rows:
 * how concentrated the money is, not how risky it is.
 */
export function PortfolioExposureChart({ viz }: { viz: PortfolioExposure }) {
  const max = Math.max(...viz.rows.map((r) => r.valueUsd ?? 0), 0.01);
  return (
    <VizFrame viz={viz}>
      <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-text-dim">
        <Marker tone={viz.simulated ? "neutral" : "accent"}>
          {viz.simulated ? "simulated" : "real money"}
        </Marker>
        <span data-testid="viz-total">{usd(viz.totalUsd)} in priced open positions</span>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {viz.rows.map((r) => (
          <li key={r.id} data-position={r.id} className="flex flex-col gap-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[12px]">
              <span className="min-w-0 break-words text-text">{r.label}</span>
              <span className="font-mono text-text">
                {r.valueUsd === null ? (
                  "unpriced"
                ) : (
                  <>
                    <span className="font-semibold">{usd(r.valueUsd)}</span>
                    <span className="text-text-mute"> · {share(r.valueUsd / viz.totalUsd)}</span>
                  </>
                )}
                {r.pnlUsd !== null && (
                  <span className="text-text-dim"> · P&amp;L {signedUsd(r.pnlUsd)}</span>
                )}
              </span>
            </div>
            {r.valueUsd !== null && (
              <span aria-hidden className="h-2 overflow-hidden rounded-full bg-chip">
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: `${String((r.valueUsd / max) * 100)}%`,
                    background: viz.simulated ? "var(--text-dim)" : "var(--accent)",
                  }}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
      <ul
        className="m-0 flex list-none flex-col gap-0.5 p-0 text-[11.5px] text-text-dim"
        data-testid="viz-concentration"
      >
        {viz.largestPosition && (
          <li>
            Largest position: {viz.largestPosition.label}, {share(viz.largestPosition.share)} of the
            total
          </li>
        )}
        {viz.largestEvent && (
          <li>
            Largest single game: {share(viz.largestEvent.share)} of the total across{" "}
            {String(viz.largestEvent.positions)} position
            {viz.largestEvent.positions === 1 ? "" : "s"}
          </li>
        )}
        {viz.unpriced > 0 && (
          <li>
            {String(viz.unpriced)} position{viz.unpriced === 1 ? " has" : "s have"} no price and{" "}
            {viz.unpriced === 1 ? "is" : "are"} not in these shares
          </li>
        )}
      </ul>
    </VizFrame>
  );
}

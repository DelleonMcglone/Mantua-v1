import { VizFrame } from "./VizFrame.tsx";
import { pp } from "./viz-format.ts";
import type { Divergence } from "./visualization-types.ts";

/**
 * Task 116 — ranked gaps around zero, in percentage points. A bar to the
 * right is a positive gap, to the left a negative one, and each row writes
 * its signed value and names the team it is for. The heading says what is
 * subtracted from what.
 */
export function MarketDivergence({ viz }: { viz: Divergence }) {
  const max = Math.max(...viz.rows.map((r) => Math.abs(r.gapPoints)), 0.1);
  return (
    <VizFrame viz={viz}>
      <div className="text-[11px] text-text-dim" data-testid="viz-comparison">
        {viz.comparison}, in percentage points
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {viz.rows.map((r) => {
          const half = (Math.abs(r.gapPoints) / max) * 50;
          const positive = r.gapPoints >= 0;
          return (
            <li key={r.id} data-row={r.id}>
              <div
                role="img"
                aria-label={`${r.outcome}, ${r.matchup}: ${pp(r.gapPoints)}${r.detail ? ` ${r.detail}` : ""}`}
                className="grid grid-cols-[minmax(0,38%)_minmax(0,1fr)_auto] items-center gap-2"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="break-words text-[12px] leading-tight text-text">
                    {r.outcome}
                  </span>
                  {r.detail && (
                    <span className="truncate text-[10.5px] text-text-mute">{r.detail}</span>
                  )}
                </span>
                <span className="relative h-2.5 min-w-0 rounded-full bg-chip">
                  <span
                    className="absolute inset-y-[-3px] left-1/2 w-px bg-text-mute"
                    aria-hidden
                  />
                  <span
                    aria-hidden
                    className="absolute inset-y-0 rounded-full"
                    style={{
                      width: `${String(half)}%`,
                      ...(positive ? { left: "50%" } : { right: "50%" }),
                      background: positive ? "var(--accent)" : "var(--amber)",
                    }}
                  />
                </span>
                <span className="w-[62px] text-right font-mono text-[12px] font-semibold text-text">
                  {pp(r.gapPoints)}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </VizFrame>
  );
}

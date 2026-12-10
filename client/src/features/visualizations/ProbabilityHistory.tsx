import { useMemo, useState } from "react";
import { chartGeometry } from "@/features/aggregator/aggregator-core.ts";
import { HistoryLegend, RangeButtons } from "./HistoryParts.tsx";
import { SOURCE_COLOR } from "./sources.ts";
import { VizFrame } from "./VizFrame.tsx";
import { asOfLabel, availableRanges, inRange, percent, type HistoryRange } from "./viz-format.ts";
import type { ProbabilityHistory as HistoryViz } from "./visualization-types.ts";

const W = 640;
const H = 140;

/**
 * Task 116 — probability over time, drawn from observed points only (the
 * comparison page's geometry: a lone point is a dot, never a line). Each
 * series states its latest value, its change between its first and last
 * observation, how many observations exist, and whether it is Mantua's
 * own recorded pool price or a reference. A range is offered only when the
 * observations reach back past it.
 */
export function ProbabilityHistory({ viz }: { viz: HistoryViz }) {
  const ranges = useMemo(() => availableRanges(viz.series), [viz.series]);
  const [range, setRange] = useState<HistoryRange>("All");
  const shown = useMemo(() => inRange(viz.series, range), [viz.series, range]);
  const g = useMemo(
    () =>
      chartGeometry(
        shown.map((s) => ({
          platform: s.key,
          label: s.label,
          status: "ok" as const,
          points: s.points,
        })),
        W,
        H,
      ),
    [shown],
  );
  // The chart in words, for a reader who cannot see it.
  const summary = shown
    .map((s) => {
      const last = s.points.at(-1);
      return `${s.label}: ${last ? `latest ${percent(last.price)}` : "no observation in range"}`;
    })
    .join("; ");
  const partialKeys = new Set(
    shown.filter((s) => s.observations > s.points.length).map((s) => s.key),
  );
  return (
    <VizFrame viz={viz}>
      <RangeButtons ranges={ranges} range={range} onChange={setRange} />
      {g && (
        <div className="flex min-w-0 gap-2">
          <div
            aria-hidden
            className="flex h-[140px] flex-col justify-between text-right font-mono text-[10px] text-text-mute"
          >
            <span>{percent(g.hi)}</span>
            <span>{percent(g.lo)}</span>
          </div>
          <div className="min-w-0 flex-1">
            <svg
              viewBox={`0 0 ${String(W)} ${String(H)}`}
              className="h-[140px] w-full"
              preserveAspectRatio="none"
              role="img"
              aria-label={`${viz.title}. ${summary}`}
            >
              <line
                x1={0}
                x2={W}
                y1={H / 2}
                y2={H / 2}
                stroke="var(--border-soft)"
                strokeDasharray="3 5"
              />
              {g.lines.map((l) => {
                const color = SOURCE_COLOR[l.platform];
                if (l.dot) {
                  // A lone observation: a zero-length round-capped stroke stays a
                  // circle however the chart is stretched.
                  return (
                    <line
                      key={l.platform}
                      data-series={l.platform}
                      data-lone
                      x1={l.dot.x}
                      x2={l.dot.x + 0.01}
                      y1={l.dot.y}
                      y2={l.dot.y}
                      stroke={color}
                      strokeWidth={8}
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                }
                // Only some observations were sent: the join between them is
                // dashed, because the path between is not in the data.
                const partial = partialKeys.has(l.platform);
                return (
                  <g key={l.platform} data-series={l.platform} data-partial={partial}>
                    <polyline
                      points={l.path}
                      fill="none"
                      stroke={color}
                      strokeWidth={2}
                      strokeDasharray={partial ? "6 6" : undefined}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })}
            </svg>
            <div className="mt-0.5 flex justify-between text-[10px] text-text-mute">
              <span>{asOfLabel(new Date(g.t0).toISOString())}</span>
              {g.t1 !== g.t0 && <span>{asOfLabel(new Date(g.t1).toISOString())}</span>}
            </div>
          </div>
        </div>
      )}
      <HistoryLegend series={shown} all={range === "All"} />
      {viz.link && (
        <a
          href={viz.link.path}
          target="_blank"
          rel="noopener"
          className="text-[11.5px] text-accent underline-offset-2 hover:underline"
        >
          {viz.link.label}
        </a>
      )}
    </VizFrame>
  );
}

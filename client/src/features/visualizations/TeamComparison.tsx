import { VizFrame, Marker } from "./VizFrame.tsx";
import { signedValue } from "./viz-format.ts";
import type {
  ComparisonMetric,
  TeamComparison as TeamComparisonViz,
} from "./visualization-types.ts";

const value = (m: ComparisonMetric, v: number): string =>
  `${signedValue(v, m.decimals)}${m.unit === "%" ? "%" : m.unit ? ` ${m.unit}` : ""}`;

function Side({
  team,
  m,
  v,
  note,
  max,
}: {
  team: string;
  m: ComparisonMetric;
  v: number;
  note: string | null;
  max: number;
}) {
  const width = max === 0 ? 0 : (Math.abs(v) / max) * 100;
  return (
    <div
      role="img"
      aria-label={`${team}: ${value(m, v)}${note ? `, ${note}` : ""}`}
      className="grid grid-cols-[minmax(0,34%)_minmax(0,1fr)_auto] items-center gap-2"
    >
      <span className="min-w-0 break-words text-[11.5px] leading-tight text-text-dim">{team}</span>
      <span className="h-2 min-w-0 overflow-hidden rounded-full bg-chip">
        <span
          className="block h-full rounded-full"
          style={{
            width: `${String(width)}%`,
            // A value below zero is hatched as well as signed, so it is not told by colour.
            background:
              v < 0
                ? "repeating-linear-gradient(135deg, var(--text-dim) 0 3px, transparent 3px 6px)"
                : "var(--accent)",
          }}
        />
      </span>
      <span className="font-mono text-[12px] font-semibold text-text">{value(m, v)}</span>
    </div>
  );
}

/**
 * Task 116 — two teams, metric by metric. Each metric has its own scale
 * (points are never drawn against percentages), says when lower is
 * better, and states the games behind each side's value.
 */
export function TeamComparison({ viz }: { viz: TeamComparisonViz }) {
  const sample = (m: ComparisonMetric): string =>
    m.leftNote !== null && m.leftNote === m.rightNote
      ? m.leftNote
      : `${viz.left}: ${m.leftNote ?? "sample not stated"} · ${viz.right}: ${m.rightNote ?? "sample not stated"}`;
  // When every metric rests on the same games, say so once, not under each.
  const samples = [...new Set(viz.metrics.map(sample))];
  const shared = samples.length === 1 ? samples[0] : null;
  return (
    <VizFrame viz={viz}>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {viz.metrics.map((m) => {
          if (m.left === null || m.right === null) return null;
          const max = Math.max(Math.abs(m.left), Math.abs(m.right));
          return (
            <li key={m.key} data-metric={m.key} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-text">
                <span>{m.label}</span>
                {m.lowerIsBetter && <Marker>lower is better</Marker>}
              </div>
              <Side team={viz.left} m={m} v={m.left} note={m.leftNote} max={max} />
              <Side team={viz.right} m={m} v={m.right} note={m.rightNote} max={max} />
              {shared === null && (
                <div className="text-[10.5px] leading-snug text-text-mute">{sample(m)}</div>
              )}
            </li>
          );
        })}
      </ul>
      {shared !== null && (
        <div data-testid="viz-sample" className="text-[10.5px] leading-snug text-text-mute">
          {shared}
        </div>
      )}
    </VizFrame>
  );
}

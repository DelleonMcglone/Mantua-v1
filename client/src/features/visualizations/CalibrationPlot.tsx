import { pct } from "./viz-format.ts";
import type { CalibrationBand } from "./visualization-types-models.ts";

/** The plot's square, inside room for the axis labels. */
const SIZE = 220;
const PAD = { left: 34, right: 8, top: 8, bottom: 26 };
const INNER = SIZE - PAD.left - PAD.right;
const TICKS = [0, 2500, 5000, 7500, 10_000];

const x = (bps: number): number => PAD.left + (bps / 10_000) * INNER;
const y = (bps: number): number => PAD.top + (1 - bps / 10_000) * INNER;
/** A band's dot grows with its games, within a readable range. */
const radius = (games: number, most: number): number =>
  3 + 4 * Math.sqrt(games / Math.max(1, most));

/**
 * Task 119 — the reliability plot: each band's mean predicted probability
 * across, how often it happened up, and the dashed diagonal where the two
 * are equal. A band with too few games is a hollow dot. The same numbers
 * are in the table beside it, so the picture carries nothing alone.
 */
export function CalibrationPlot({ bands }: { bands: readonly CalibrationBand[] }) {
  const most = Math.max(...bands.map((b) => b.games));
  const summary = bands
    .map(
      (b) =>
        `predicted ${pct(b.meanPredictedBps)}, happened ${pct(b.observedBps)}, ${String(b.games)} ${b.games === 1 ? "game" : "games"}`,
    )
    .join("; ");
  return (
    <svg
      data-testid="calibration-plot"
      viewBox={`0 0 ${String(SIZE)} ${String(SIZE)}`}
      role="img"
      aria-label={`Predicted probability against how often it happened. ${summary}.`}
      className="h-auto w-full max-w-[260px] shrink-0"
    >
      {TICKS.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={y(0)} y2={y(10_000)} stroke="var(--border-soft)" />
          <line x1={x(0)} x2={x(10_000)} y1={y(t)} y2={y(t)} stroke="var(--border-soft)" />
          <text x={x(t)} y={y(0) + 11} textAnchor="middle" fontSize="8" fill="var(--text-mute)">
            {String(t / 100)}
          </text>
          <text x={x(0) - 4} y={y(t) + 3} textAnchor="end" fontSize="8" fill="var(--text-mute)">
            {String(t / 100)}
          </text>
        </g>
      ))}
      <line
        data-testid="calibration-diagonal"
        x1={x(0)}
        y1={y(0)}
        x2={x(10_000)}
        y2={y(10_000)}
        stroke="var(--text-dim)"
        strokeDasharray="4 3"
      />
      {bands.map((b) => (
        <circle
          key={b.fromBps}
          data-band={b.fromBps}
          data-thin={b.thin ? "true" : "false"}
          cx={x(b.meanPredictedBps)}
          cy={y(b.observedBps)}
          r={radius(b.games, most)}
          fill={b.thin ? "var(--bg-elev)" : "var(--accent-2)"}
          stroke="var(--accent-2)"
          strokeWidth="1.5"
        />
      ))}
      <text x={x(5000)} y={SIZE - 3} textAnchor="middle" fontSize="8.5" fill="var(--text-dim)">
        Predicted, %
      </text>
      <text
        x={9}
        y={y(5000)}
        textAnchor="middle"
        fontSize="8.5"
        fill="var(--text-dim)"
        transform={`rotate(-90 9 ${String(y(5000))})`}
      >
        Happened, %
      </text>
    </svg>
  );
}

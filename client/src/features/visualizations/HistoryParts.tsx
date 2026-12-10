import { SOURCE_COLOR } from "./sources.ts";
import { Marker } from "./VizFrame.tsx";
import { changePoints, percent, pp, type HistoryRange } from "./viz-format.ts";
import type { HistorySeries } from "./visualization-types.ts";

/**
 * Task 116 — the time-range buttons of a history chart. Only the ranges
 * the observations support are passed in; with one range there is nothing
 * to choose and nothing is drawn.
 */
export function RangeButtons({
  ranges,
  range,
  onChange,
}: {
  ranges: readonly HistoryRange[];
  range: HistoryRange;
  onChange: (r: HistoryRange) => void;
}) {
  if (ranges.length < 2) return null;
  return (
    <div role="group" aria-label="Time range" className="flex gap-1">
      {ranges.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={r === range}
          onClick={() => {
            onChange(r);
          }}
          className={`min-h-9 min-w-11 cursor-pointer rounded-sm border px-2 py-0.5 font-mono text-[11px] transition-colors ${
            r === range
              ? "border-accent text-text"
              : "border-border-soft text-text-mute hover:text-text"
          }`}
        >
          {r}
        </button>
      ))}
    </div>
  );
}

/**
 * Each series in words: its latest value, its change between its first
 * and last observation shown, whether it is Mantua's own recorded pool
 * price or a reference, and how many observations exist (and how many of
 * them are drawn). A recorded price is not a quote a trade fills at now.
 */
export function HistoryLegend({ series, all }: { series: readonly HistorySeries[]; all: boolean }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {series.map((s) => {
        const last = s.points.at(-1);
        const change = changePoints(s);
        return (
          <li
            key={s.key}
            data-series-row={s.key}
            className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px] text-text-dim"
          >
            <span
              aria-hidden
              className="h-2 w-2 self-center rounded-full"
              style={{ background: SOURCE_COLOR[s.key] }}
            />
            <span className="text-text">{s.label}</span>
            <span className="font-mono font-semibold text-text">
              {last ? percent(last.price) : "no observation in range"}
            </span>
            {change !== null && <span className="font-mono">{pp(change)}</span>}
            {s.mantuaPool ? (
              <Marker tone="accent">Mantua price, recorded</Marker>
            ) : (
              <Marker>reference</Marker>
            )}
            <span className="text-text-mute">
              {s.observations === 1 ? "1 observation" : `${String(s.observations)} observations`}
              {s.observations > s.points.length && all ? `, ${String(s.points.length)} shown` : ""}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

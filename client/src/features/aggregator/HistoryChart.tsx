import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { API_BASE } from "@/lib/api.ts";
import {
  chartGeometry,
  PLATFORM_COLOR,
  priceCents,
  valuesAt,
  type HistoryResult,
} from "./aggregator-core.ts";
import type { HistoryState } from "./use-aggregator.ts";

const W = 640;
const H = 200;

const when = (ms: number): string =>
  new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric" });

/**
 * Each platform's price history for the same team, overlaid on one time
 * axis and one price axis, with the CSV behind it. A platform with no
 * series is listed under the chart with the reason, never drawn as a guess.
 */
export function HistoryChart({
  state,
  historyPath,
  team,
}: {
  state: HistoryState;
  historyPath: string;
  team: string;
}) {
  const csvHref = `${API_BASE}${historyPath}&format=csv`;
  return (
    <section
      data-testid="history-chart"
      aria-label={`Price history, ${team === "Draw" ? "the Draw" : `${team} to win`}`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-text">
          Price history, {team === "Draw" ? "the Draw" : `${team} to win`}
        </h3>
        <a
          data-testid="download-csv"
          href={csvHref}
          download
          className="inline-flex items-center gap-1.5 rounded-sm border border-border px-2.5 py-1.5 text-[12px] font-medium text-text-dim transition-colors hover:text-text"
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
          Download CSV
        </a>
      </div>
      {state.loading && (
        <p role="status" className="text-[12.5px] text-text-dim">
          Loading price history…
        </p>
      )}
      {state.failed && (
        <p role="alert" className="text-[12.5px] text-text-dim">
          Price history is unavailable right now.
        </p>
      )}
      {state.history && <Chart history={state.history} />}
    </section>
  );
}

function Chart({ history }: { history: HistoryResult }) {
  const g = useMemo(() => chartGeometry(history.series, W, H), [history]);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const missing = history.series.filter((s) => s.status !== "ok");
  const hoverMs = g && hoverX !== null ? g.t0 + (hoverX / W) * (g.t1 - g.t0) : null;
  const hover = g && hoverMs !== null ? valuesAt(g, hoverMs) : null;

  return (
    <div className="rounded-md border border-border-soft bg-panel-solid p-4">
      {g ? (
        <>
          <ul
            data-testid="history-legend"
            className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px]"
          >
            {g.lines.map((l) => (
              <li key={l.platform} className="inline-flex items-center gap-1.5 text-text-dim">
                <span
                  aria-hidden
                  className="h-2 w-2 rounded-full"
                  style={{ background: PLATFORM_COLOR[l.platform] }}
                />
                {l.label}
                <span className="font-mono font-semibold text-text">
                  {priceCents(hover?.find((v) => v.platform === l.platform)?.price ?? l.last.price)}
                </span>
              </li>
            ))}
            <li className="ml-auto text-[11px] text-text-mute">
              {hoverMs !== null ? when(hoverMs) : "latest"}
            </li>
          </ul>
          <div className="flex gap-2">
            <div
              aria-hidden
              className="flex h-[200px] flex-col justify-between text-right font-mono text-[10px] text-text-mute"
            >
              <span>{priceCents(g.hi)}</span>
              <span>{priceCents((g.hi + g.lo) / 2)}</span>
              <span>{priceCents(g.lo)}</span>
            </div>
            <svg
              viewBox={`0 0 ${String(W)} ${String(H)}`}
              className="h-[200px] w-full"
              preserveAspectRatio="none"
              role="img"
              aria-label={`Price history by platform, ${priceCents(g.lo)} to ${priceCents(g.hi)}`}
              onMouseMove={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                setHoverX(Math.min(W, Math.max(0, ((e.clientX - box.left) / box.width) * W)));
              }}
              onMouseLeave={() => {
                setHoverX(null);
              }}
            >
              {[0, 0.5, 1].map((f) => (
                <line
                  key={f}
                  x1={0}
                  x2={W}
                  y1={H * f}
                  y2={H * f}
                  stroke="var(--border-soft)"
                  strokeDasharray="3 5"
                />
              ))}
              {g.lines.map((l) =>
                l.dot ? (
                  <circle
                    key={l.platform}
                    data-series={l.platform}
                    cx={l.dot.x}
                    cy={l.dot.y}
                    r={4}
                    fill={PLATFORM_COLOR[l.platform]}
                  />
                ) : (
                  <polyline
                    key={l.platform}
                    data-series={l.platform}
                    points={l.path}
                    fill="none"
                    stroke={PLATFORM_COLOR[l.platform]}
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                ),
              )}
              {hoverX !== null && (
                <line x1={hoverX} x2={hoverX} y1={0} y2={H} stroke="var(--text-mute)" />
              )}
            </svg>
          </div>
          <div className="mt-1 flex justify-between pl-9 text-[10px] text-text-mute">
            <span>{when(g.t0)}</span>
            <span>{when(g.t1)}</span>
          </div>
        </>
      ) : (
        <p className="py-6 text-center text-[12.5px] text-text-dim">
          No platform returned price history for this market yet.
        </p>
      )}
      {missing.length > 0 && (
        <ul data-testid="history-missing" className="mt-3 space-y-1 text-[11.5px] text-text-mute">
          {missing.map((s) => (
            <li key={s.platform}>{s.note}</li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-text-mute">{history.notes[0]}</p>
    </div>
  );
}

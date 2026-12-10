import { brierVerdict } from "./adapter-calibration.ts";
import { VizFrame, Marker } from "./VizFrame.tsx";
import { asOfLabel, pct } from "./viz-format.ts";
import type { Calibration } from "./visualization-types-p1.ts";

const S = 200;
const at = (bps: number): number => (bps / 10_000) * S;
const band = (from: number, to: number): string => `${String(from / 100)}–${String(to / 100)}%`;

/**
 * Task 119 — predicted against observed. The dashed diagonal is perfect
 * calibration; each band with games is a point, filled when it has
 * enough games to read and hollow when it does not, larger with more
 * games. The table under it carries every number. The Brier pair is
 * on the same games, and is put in words only as the tool reads it against chance.
 */
export function CalibrationChart({ viz }: { viz: Calibration }) {
  const used = viz.bins.filter((b) => b.count > 0);
  const most = Math.max(...used.map((b) => b.count), 1);
  const verdict = brierVerdict(viz);
  const from = asOfLabel(viz.period?.from ?? null);
  const to = asOfLabel(viz.period?.to ?? null);
  const cell = "px-1.5 py-1 text-right font-mono text-[11.5px] text-text";
  const head = "px-1.5 py-1 text-right text-[10.5px] font-normal text-text-mute";
  return (
    <VizFrame viz={viz}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-text-dim">
        <span data-testid="viz-sample">{String(viz.games)} settled games</span>
        {from && to && (
          <span>
            · games from {from} to {to}
          </span>
        )}
        <span>
          ·{" "}
          {viz.modelVersion
            ? `version ${viz.modelVersion}`
            : viz.versions.length === 1
              ? "one model version"
              : `${String(viz.versions.length)} model versions together`}
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap items-start gap-4">
        <svg
          viewBox={`-4 -4 ${String(S + 8)} ${String(S + 8)}`}
          className="w-full max-w-[220px] shrink-0"
          role="img"
          aria-label={`Reliability diagram: ${used
            .map((b) => `${band(b.fromBps, b.toBps)} forecast, happened ${pct(b.hitRateBps ?? 0)}`)
            .join("; ")}`}
        >
          <rect x={0} y={0} width={S} height={S} fill="none" stroke="var(--border-soft)" />
          <line x1={0} y1={S} x2={S} y2={0} stroke="var(--text-mute)" strokeDasharray="4 5" />
          {used.map((b) => (
            <circle
              key={b.fromBps}
              data-bin={b.fromBps}
              data-enough={b.enough}
              cx={at(b.meanPredictedBps ?? 0)}
              cy={S - at(b.hitRateBps ?? 0)}
              r={4 + 6 * Math.sqrt(b.count / most)}
              fill={b.enough ? "var(--accent)" : "none"}
              stroke="var(--accent)"
              strokeWidth={1.5}
              strokeDasharray={b.enough ? undefined : "3 3"}
            />
          ))}
        </svg>
        <div className="flex min-w-0 flex-1 basis-[200px] flex-col gap-1 text-[10.5px] text-text-mute">
          <span>Across: what Mantua predicted. Up: how often it happened.</span>
          <span>Dashed line: predicted and observed agree.</span>
          <span>Filled: at least {String(viz.minPerBand)} games. Hollow: too few to read.</span>
        </div>
      </div>
      <table className="w-full table-fixed border-collapse" data-testid="viz-bins">
        <caption className="sr-only">
          Predicted probability bands against observed frequency
        </caption>
        <thead>
          <tr>
            <th scope="col" className={`${head} text-left`}>
              Band
            </th>
            <th scope="col" className={head}>
              Games
            </th>
            <th scope="col" className={head}>
              Predicted
            </th>
            <th scope="col" className={head}>
              Happened
            </th>
          </tr>
        </thead>
        <tbody>
          {used.map((b) => (
            <tr key={b.fromBps} data-band={b.fromBps} className="border-t border-border-soft">
              <th
                scope="row"
                className="py-1 pr-2 text-left text-[11.5px] font-normal text-text-dim"
              >
                {band(b.fromBps, b.toBps)} {!b.enough && <Marker>too few</Marker>}
              </th>
              <td className={cell}>{String(b.count)}</td>
              <td className={cell}>{pct(b.meanPredictedBps ?? 0)}</td>
              <td className={cell}>{pct(b.hitRateBps ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {viz.scores && (
        <div data-testid="viz-brier" className="flex flex-col gap-0.5 text-[11.5px] text-text-dim">
          <span>
            Brier score on the same {String(viz.scores.n)} games (lower is better): Mantua{" "}
            <span className="font-mono font-semibold text-text">
              {viz.scores.mantuaBrier.toFixed(3)}
            </span>
            , reference price{" "}
            <span className="font-mono font-semibold text-text">
              {viz.scores.referenceBrier.toFixed(3)}
            </span>
          </span>
          {verdict && <span>{verdict}</span>}
        </div>
      )}
    </VizFrame>
  );
}

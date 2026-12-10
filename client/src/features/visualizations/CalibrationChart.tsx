import { CalibrationPlot } from "./CalibrationPlot.tsx";
import { VizFrame, Marker } from "./VizFrame.tsx";
import { dayLabel, pct, pp } from "./viz-format.ts";
import type { Calibration, CalibrationVerdict } from "./visualization-types-models.ts";

/** The Brier comparison in words; the label is the result's, not worked out here. */
const VERDICT: Record<CalibrationVerdict, string> = {
  better: "Mantua's forecasts scored better than the reference price on these games.",
  worse: "The reference price scored better than Mantua's forecasts on these games.",
  noise: "The difference is within the noise: these games cannot tell the two apart.",
  too_few: "Too few games to judge the difference.",
};

const games = (n: number): string => `${String(n)} ${n === 1 ? "game" : "games"}`;
const SHOWN_VERSIONS = 3;

function sampleLine(viz: Calibration): string {
  const from = dayLabel(viz.period?.from ?? null);
  const to = dayLabel(viz.period?.to ?? null);
  const when = from && to ? (from === to ? ` · ${from}` : ` · ${from} to ${to}`) : "";
  return `${games(viz.games)} settled, with a reference price${when}`;
}

function leftOutLine(viz: Calibration): string | null {
  const parts = [
    viz.leftOut.pending > 0 ? `${games(viz.leftOut.pending)} not settled yet` : null,
    viz.leftOut.noReference > 0
      ? `${games(viz.leftOut.noReference)} without a reference price`
      : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? `Not scored: ${parts.join(", ")}.` : null;
}

/**
 * Task 119 — Mantua's forecast record (specification §6.3): the
 * reliability plot with its diagonal, the same bands as a table with the
 * games behind each, the period, the model versions and both Brier scores
 * on the same games. Below the minimum it says how many games there are
 * and how many are needed, and draws no plot and no verdict.
 */
export function CalibrationChart({ viz }: { viz: Calibration }) {
  const left = leftOutLine(viz);
  const more = viz.versions.length - SHOWN_VERSIONS;
  return (
    <VizFrame viz={viz}>
      <p data-testid="viz-sample" className="m-0 text-[12px] text-text-dim">
        {sampleLine(viz)}
      </p>
      {viz.sufficient ? (
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start">
          <CalibrationPlot bands={viz.bands} />
          <table className="w-full min-w-0 border-collapse text-[11.5px]" data-testid="viz-bands">
            <caption className="sr-only">Predicted against observed, by probability band</caption>
            <thead>
              <tr className="text-left text-text-mute">
                <th scope="col" className="py-1 pr-2 font-normal">
                  Band
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-normal">
                  Games
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-normal">
                  Predicted
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Happened
                </th>
              </tr>
            </thead>
            <tbody>
              {viz.bands.map((b) => (
                <tr key={b.fromBps} data-band={b.fromBps} className="border-t border-border-soft">
                  <th scope="row" className="py-1 pr-2 text-left font-normal text-text-dim">
                    {String(b.fromBps / 100)}–{String(b.toBps / 100)}%{" "}
                    {b.thin ? <Marker>thin</Marker> : null}
                  </th>
                  <td className="py-1 pr-2 text-right font-mono text-text">{b.games}</td>
                  <td className="py-1 pr-2 text-right font-mono text-text">
                    {pct(b.meanPredictedBps)}
                  </td>
                  <td className="py-1 text-right font-mono text-text">
                    {pct(b.observedBps)}{" "}
                    <span className="whitespace-nowrap text-text-mute">
                      ({pp((b.observedBps - b.meanPredictedBps) / 100)})
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p data-testid="viz-insufficient" className="m-0 text-[12px] leading-snug text-text">
          Too few settled games to draw a calibration chart: {viz.games} so far, {viz.minimumGames}{" "}
          needed. No conclusion can be drawn yet.
        </p>
      )}
      {viz.brier ? (
        <p data-testid="viz-brier" className="m-0 text-[12px] leading-snug text-text">
          Brier score, lower is better, on the same {games(viz.games)}: Mantua{" "}
          <span className="font-mono font-semibold">{viz.brier.model.toFixed(3)}</span>, reference
          price <span className="font-mono font-semibold">{viz.brier.baseline.toFixed(3)}</span>.{" "}
          {VERDICT[viz.brier.verdict]}
        </p>
      ) : null}
      <div className="flex flex-col gap-0.5 text-[11.5px] leading-snug text-text-dim">
        {viz.calibrationErrorPoints !== null ? (
          <span data-testid="viz-calibration-error">
            Average gap between predicted and happened: {viz.calibrationErrorPoints.toFixed(1)}{" "}
            points. A band marked thin has too few games to read on its own.
          </span>
        ) : null}
        {left ? <span data-testid="viz-left-out">{left}</span> : null}
        {viz.versions.length > 0 ? (
          <span data-testid="viz-versions" className="[overflow-wrap:anywhere]">
            Forecast versions:{" "}
            {viz.versions
              .slice(0, SHOWN_VERSIONS)
              .map((v) => `${v.version} (${games(v.games)})`)
              .join(", ")}
            {more > 0 ? `, and ${String(more)} more` : ""}
          </span>
        ) : null}
      </div>
    </VizFrame>
  );
}

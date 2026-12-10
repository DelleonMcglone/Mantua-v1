import { asOfLabel } from "./viz-format.ts";
import { VizFrame, Marker } from "./VizFrame.tsx";
import type { LiveGame } from "./visualization-types-p1.ts";

const cell = (v: number | string | null): string => (v === null ? "–" : String(v));
const periodName = (p: number): string =>
  p <= 4 ? `Q${String(p)}` : p === 5 ? "OT" : `OT${String(p - 4)}`;

/**
 * Task 118 — a game's scoreboard: the score, where the game stands,
 * points by quarter and the box-score lines the feed sent. Real tables, so
 * a screen reader gets rows and columns. Nothing here is a probability; a
 * game in play is marked as such and carries the box score's own time in
 * the frame's source line.
 */
export function LiveScoreboard({ viz }: { viz: LiveGame }) {
  const where = [
    viz.period === null ? null : periodName(viz.period),
    viz.clock,
    viz.possession ? `ball: ${viz.possession}` : null,
  ].filter((x): x is string => x !== null);
  const boxWhen = asOfLabel(viz.boxAsOf);
  const th = "px-1.5 py-1 text-right font-mono text-[10.5px] font-normal text-text-mute";
  const td = "px-1.5 py-1 text-right font-mono text-[12px] text-text";
  const name = "max-w-0 truncate py-1 pr-2 text-left text-[12px] font-normal text-text-dim";
  return (
    <VizFrame viz={viz}>
      <div className="flex flex-wrap items-center gap-2">
        <Marker tone={viz.state === "in play" ? "live" : "neutral"}>{viz.state}</Marker>
        {where.length > 0 && (
          <span data-testid="viz-game-clock" className="font-mono text-[11.5px] text-text-dim">
            {where.join(" · ")}
          </span>
        )}
      </div>
      <div
        className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-[13px]"
        data-testid="viz-score"
      >
        <span className="min-w-0 truncate text-text">{viz.away}</span>
        <span className="font-mono font-semibold text-text">{cell(viz.awayScore)}</span>
        <span className="min-w-0 truncate text-text">{viz.home}</span>
        <span className="font-mono font-semibold text-text">{cell(viz.homeScore)}</span>
      </div>
      {viz.periods.length > 0 && (
        <table className="w-full table-fixed border-collapse" data-testid="viz-periods">
          <caption className="sr-only">Points by quarter</caption>
          <thead>
            <tr>
              <th scope="col" className="w-[38%]" />
              {viz.periods.map((p) => (
                <th key={p.period} scope="col" className={th}>
                  {periodName(p.period)}
                  {p.inProgress ? " now" : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["away", "home"] as const).map((side) => (
              <tr key={side} className="border-t border-border-soft">
                <th scope="row" className={name}>
                  {viz[side]}
                </th>
                {viz.periods.map((p) => (
                  <td key={p.period} className={td}>
                    {cell(p[side])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {viz.box.length > 0 && (
        <table className="w-full table-fixed border-collapse" data-testid="viz-box">
          <caption className="caption-bottom pt-1 text-left text-[10.5px] text-text-mute">
            Box score, whole game so far
            {boxWhen ? `, as of ${boxWhen}` : ", time not stated"}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="w-[44%]" />
              <th scope="col" className={`${th} truncate`}>
                {viz.away}
              </th>
              <th scope="col" className={`${th} truncate`}>
                {viz.home}
              </th>
            </tr>
          </thead>
          <tbody>
            {viz.box.map((b) => (
              <tr key={b.key} data-box={b.key} className="border-t border-border-soft">
                <th scope="row" className={name}>
                  {b.label}
                </th>
                <td className={td}>{cell(b.away)}</td>
                <td className={td}>{cell(b.home)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </VizFrame>
  );
}

import { SOURCE_COLOR } from "./sources.ts";
import { VizFrame, Marker } from "./VizFrame.tsx";
import { pct, pp } from "./viz-format.ts";
import type { MatchupProbability, RowRole } from "./visualization-types.ts";

/** What a row's number is, in the reader's words. */
const ROLE: Record<RowRole, string> = {
  reference: "reference",
  executable: "executable on Mantua",
  "not tradable": "pool not open or price stale",
  model: "a model's estimate, not a price",
  "display only": "display only, never traded",
};

/**
 * Task 116 — a matchup's win probability, one two-sided bar per source:
 * the away team from the left, the home team from the right, both
 * percentages written out. Each bar says what it is (a reference, a price
 * a Mantua trade fills at, the served model, a display-only blend),
 * the model's version and its distance from the sportsbook line. Below,
 * what is served for this game (Task 119).
 */
export function ProbabilityBar({ viz }: { viz: MatchupProbability }) {
  return (
    <VizFrame viz={viz}>
      <div className="flex items-baseline justify-between gap-3 text-[11.5px] text-text-dim">
        <span className="min-w-0 truncate">{viz.away}</span>
        <span className="min-w-0 truncate text-right">{viz.home}</span>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {viz.rows.map((r) => (
          <li key={r.sourceKind} className="flex flex-col gap-1" data-source={r.sourceKind}>
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-text-dim">
              <span>{r.label}</span>
              <Marker tone={r.role === "executable" ? "accent" : "neutral"}>{ROLE[r.role]}</Marker>
              {r.version && (
                <span className="font-mono text-[10.5px] text-text-mute">version {r.version}</span>
              )}
              {r.vsLinePoints !== null && (
                <span data-testid="viz-vs-line" className="font-mono text-[10.5px] text-text-dim">
                  {viz.home} {pp(r.vsLinePoints)} vs the line
                </span>
              )}
            </div>
            <div
              role="img"
              aria-label={`${r.label}: ${viz.away} ${pct(r.awayBps)}, ${viz.home} ${pct(r.homeBps)}`}
              className="flex items-center gap-2"
            >
              <span className="w-[46px] shrink-0 font-mono text-[12px] text-text">
                {pct(r.awayBps)}
              </span>
              <span className="flex h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-chip">
                <span
                  className="h-full border-r-2 border-bg-elev opacity-45"
                  style={{
                    width: `${String(r.awayBps / 100)}%`,
                    background: SOURCE_COLOR[r.sourceKind],
                  }}
                />
                <span
                  className="h-full"
                  style={{
                    width: `${String(r.homeBps / 100)}%`,
                    background: SOURCE_COLOR[r.sourceKind],
                  }}
                />
              </span>
              <span className="w-[46px] shrink-0 text-right font-mono text-[12px] font-semibold text-text">
                {pct(r.homeBps)}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <ul
        data-testid="viz-model-status"
        className="m-0 flex list-none flex-col gap-0.5 p-0 text-[11.5px] leading-snug text-text-dim"
      >
        {viz.status.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </VizFrame>
  );
}

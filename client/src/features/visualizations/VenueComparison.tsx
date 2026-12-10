import { SOURCE_COLOR } from "./sources.ts";
import { VizFrame, Marker } from "./VizFrame.tsx";
import { asOfLabel, pct, position, zoomAxis } from "./viz-format.ts";
import type {
  SourceKind,
  VenueComparison as VenueComparisonViz,
  VenueRow,
} from "./visualization-types.ts";

/** One shape per source, so a quote is told by shape as well as colour. */
const GLYPH: Record<SourceKind, string> = {
  sportsbook: "◆",
  mantua_model: "✦",
  mantua_blend: "✧",
  mantua_market: "●",
  polymarket: "▲",
  kalshi: "■",
};

function Row({ row }: { row: VenueRow }) {
  const priced = row.quotes.filter((q) => q.bps !== null);
  // Quotes share an axis only when they are in the same state.
  const axis = row.sameState ? zoomAxis(priced.map((q) => q.bps ?? 0)) : null;
  return (
    <li className="flex flex-col gap-1.5" data-row={row.id}>
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-text">
        <span className="min-w-0 truncate font-medium">{row.outcome} to win</span>
        {row.phase === "live" && <Marker tone="live">in play</Marker>}
        {(row.phase === "final" || row.phase === "postponed") && <Marker>{row.phase}</Marker>}
        <span className="min-w-0 truncate text-[10.5px] text-text-mute">{row.matchup}</span>
      </div>
      {!row.sameState && (
        <div data-testid="viz-mixed-state" className="text-[10.5px] text-text-mute">
          Pregame and in-play prices are listed, not drawn on one axis.
        </div>
      )}
      {axis && (
        <div aria-hidden className="flex items-center gap-2">
          <span className="w-9 shrink-0 text-right font-mono text-[10px] text-text-mute">
            {String(axis.lo / 100)}%
          </span>
          <span className="relative h-4 min-w-0 flex-1">
            <span className="absolute inset-x-0 top-1/2 h-px bg-border-soft" />
            {priced.map((q) => (
              <span
                key={q.sourceKind}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[11px] leading-none"
                style={{
                  left: `${String(position(q.bps ?? 0, axis))}%`,
                  color: SOURCE_COLOR[q.sourceKind],
                }}
              >
                {GLYPH[q.sourceKind]}
              </span>
            ))}
          </span>
          <span className="w-9 shrink-0 font-mono text-[10px] text-text-mute">
            {String(axis.hi / 100)}%
          </span>
        </div>
      )}
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {row.quotes.map((q) => {
          const when = asOfLabel(q.asOf);
          return (
            <li
              key={q.sourceKind}
              data-source={q.sourceKind}
              className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px] text-text-dim"
            >
              <span aria-hidden style={{ color: SOURCE_COLOR[q.sourceKind] }}>
                {GLYPH[q.sourceKind]}
              </span>
              <span className="text-text">{q.label}</span>
              <span className="font-mono font-semibold text-text">
                {q.bps === null ? "unavailable" : pct(q.bps)}
              </span>
              {q.bps !== null && <span className="text-text-mute">{q.quoteType}</span>}
              {q.executable ? (
                <Marker tone="accent">executable on Mantua</Marker>
              ) : q.sourceKind === "mantua_market" ? (
                <Marker>not tradable now</Marker>
              ) : (
                <Marker>reference</Marker>
              )}
              {q.live && <Marker tone="live">in play</Marker>}
              {when && <span className="text-text-mute">{when}</span>}
              {q.note && <span className="basis-full text-[10.5px] text-text-mute">{q.note}</span>}
            </li>
          );
        })}
      </ul>
    </li>
  );
}

/**
 * Task 116 — the same team's price on each source. Per game: the quotes on
 * one zoomed axis with labelled ends, then each quote written out with its
 * type, its time, whether it is in play and whether a Mantua trade fills at
 * it. A source with no price says so; it is never drawn at zero.
 */
export function VenueComparison({ viz }: { viz: VenueComparisonViz }) {
  return (
    <VizFrame viz={viz}>
      <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
        {viz.rows.map((r) => (
          <Row key={r.id} row={r} />
        ))}
      </ul>
    </VizFrame>
  );
}

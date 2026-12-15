import { formatSidePrice, marketSides, sideShort } from "../side-price.ts";
import type { Side } from "../trade-ticket-core.ts";
import type { SlateEvent } from "../use-slate.ts";

/**
 * Buy / Sell tabs and the side buttons (two, or three with a Draw). Picking a side is tap one of
 * the budget; both directions are first-class before and during the game
 * (T-003, D-103).
 */
export function TicketSides({
  event,
  side,
  direction,
  onPick,
  onDirection,
}: {
  event: SlateEvent;
  side: Side;
  direction: "buy" | "sell";
  onPick: (side: Side) => void;
  onDirection: (d: "buy" | "sell") => void;
}) {
  // Two sides, or three where the game has a Draw market.
  const sides = marketSides(event);
  return (
    <>
      <div className="mt-3 flex gap-4 border-b border-border-soft text-[13px]">
        {(["buy", "sell"] as const).map((d) => (
          <button
            key={d}
            type="button"
            data-direction={d}
            onClick={() => {
              onDirection(d);
            }}
            className={`min-h-11 px-1 pb-2 capitalize cursor-pointer md:min-h-0 md:px-0 ${
              direction === d
                ? "border-b-2 border-text font-semibold text-text"
                : "text-text-dim hover:text-text"
            }`}
          >
            {d}
          </button>
        ))}
      </div>
      <div className={`mt-3 grid gap-2 ${sides.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
        {sides.map((idx) => (
          <button
            key={idx}
            type="button"
            data-side={idx}
            aria-pressed={side === idx}
            onClick={() => {
              onPick(idx);
            }}
            className={`min-h-11 rounded-md px-3 py-2.5 text-center font-mono text-[13px] font-semibold transition-colors cursor-pointer md:min-h-0 ${
              side === idx ? "bg-accent text-white" : "bg-chip text-text hover:bg-accent/25"
            }`}
          >
            {sideShort(event, idx)} {formatSidePrice(event, idx).cents}
          </button>
        ))}
      </div>
    </>
  );
}

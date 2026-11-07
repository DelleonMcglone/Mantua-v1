import { FlaskConical } from "lucide-react";
import { Banner } from "@/components/ui/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { Side } from "../trade-ticket-core.ts";
import type { SlateEvent } from "../use-slate.ts";
import { TicketAmount } from "./TicketAmount.tsx";
import { TicketSides } from "./TicketSides.tsx";
import { usePaperTicket } from "./use-paper-ticket.ts";

/**
 * Task 109 (D-145) — the paper half of the trade ticket. Same sides, same
 * amount row, same review layout as the real ticket, but the button reads
 * "Place paper trade", the balance line is the paper portfolio's virtual
 * cash, and the executed card says "Paper trade recorded". "Trade for
 * real" hands the side and amount to the real ticket for a FRESH quote
 * and the user's own Confirm — a paper fill never converts on its own.
 */
export function PaperTicket({
  event,
  outcomeIndex,
  onPick,
  onViewPaperPortfolio,
  onTradeForReal,
  initialDirection,
  initialAmount,
}: {
  event: SlateEvent;
  outcomeIndex: Side;
  onPick: (side: Side) => void;
  onViewPaperPortfolio: () => void;
  onTradeForReal: (direction: "buy" | "sell", amount: string) => void;
  initialDirection?: "buy" | "sell" | undefined;
  initialAmount?: string | undefined;
}) {
  const t = usePaperTicket({ event, outcomeIndex, initialDirection, initialAmount });
  const chosen = outcomeIndex === 0 ? event.home : event.away;
  const login = () => {
    window.dispatchEvent(new Event("mantua:open-login"));
  };
  const held = t.heldContracts === null ? null : BigInt(Math.round(t.heldContracts * 1e6));
  const placed = t.placed;

  return (
    <div data-testid="paper-ticket">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <p className="text-[12px] text-text-dim">
            {event.away.name} at {event.home.name}
          </p>
          <p className="text-[15px] font-semibold">{chosen.name}</p>
        </div>
        {t.authenticated && (
          <p data-testid="paper-balance-line" className="text-right text-[11px] text-text-dim">
            Paper balance{" "}
            <span className="font-mono text-text">
              {t.cashUsdc === null ? "—" : `$${t.cashUsdc.toFixed(2)}`}
            </span>
            <span className="block text-[10px] text-text-mute">
              {t.cashUsdc === null
                ? "starts from your wallet balance on the first paper trade"
                : "virtual USDC · not your wallet"}
            </span>
          </p>
        )}
      </div>

      <TicketSides
        event={event}
        side={outcomeIndex}
        direction={t.ticket.direction}
        onPick={onPick}
        onDirection={(d) => {
          t.tap({ kind: "direction", direction: d });
        }}
      />

      {placed ? (
        <div
          role="status"
          data-testid="paper-trade-recorded"
          className="mt-4 rounded-md border border-accent/40 bg-accent/10 p-4"
        >
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <FlaskConical className="h-5 w-5" aria-hidden="true" /> Paper trade recorded
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-text">
            Simulated {placed.fill.direction === "buy" ? "buy" : "sell"} of{" "}
            <span className="font-mono">{placed.fill.contracts.toFixed(2)}</span> {chosen.name}{" "}
            contracts {placed.fill.direction === "buy" ? "for" : "returning"}{" "}
            <span className="font-mono">${placed.fill.usdc.toFixed(2)}</span> at{" "}
            {(placed.fill.fillPriceBps / 100).toFixed(1)}¢ (
            {placed.fill.fillSource === "pool" ? "pool quote" : "reference line"}).
          </p>
          <p className="mt-1 text-[12px] text-text-dim">
            No USDC moved and nothing was signed. Paper cash now{" "}
            <span className="font-mono text-text">${placed.cashUsdc.toFixed(2)}</span>. It settles
            from the final score like the market does.
          </p>
          <div className="mt-3 flex gap-2">
            <Button
              variant="primary"
              size="sm"
              className="h-11 flex-1 md:h-8"
              onClick={onViewPaperPortfolio}
            >
              View paper portfolio
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-11 flex-1 border-border-soft md:h-8"
              data-testid="trade-for-real"
              onClick={() => {
                onTradeForReal(
                  placed.fill.direction,
                  placed.fill.direction === "buy"
                    ? String(placed.fill.usdc)
                    : String(placed.fill.contracts),
                );
              }}
            >
              Trade for real
            </Button>
          </div>
          <button
            type="button"
            className="mt-2 w-full text-center text-[11px] text-text-dim underline-offset-2 hover:underline cursor-pointer"
            onClick={() => {
              t.tap({ kind: "reset" });
            }}
          >
            Another paper trade
          </button>
        </div>
      ) : (
        <>
          <TicketAmount
            amount={t.ticket.amount}
            direction={t.ticket.direction}
            contractBalance={held}
            onTap={t.tap}
          />
          <div
            className={`mt-3 min-h-[38px] text-[12px] leading-relaxed text-text-dim transition-opacity ${
              t.quoting && t.quote ? "opacity-60" : ""
            }`}
            aria-busy={t.quoting}
          >
            {t.quoting && !t.quote && <span role="status">Pricing…</span>}
            {t.quote?.fill && t.quote.direction === "buy" && (
              <p data-testid="paper-you-get">
                You get{" "}
                <span className="font-mono text-text">{t.quote.fill.contracts.toFixed(2)}</span>{" "}
                paper contracts · pays{" "}
                <span className="font-mono text-text">
                  ${(t.quote.payoutIfWinUsdc ?? t.quote.fill.contracts).toFixed(2)}
                </span>{" "}
                if the {chosen.name} win
              </p>
            )}
            {t.lines.length > 0 && (
              <dl
                data-testid="paper-lines"
                className="mt-2 grid grid-cols-2 gap-y-0.5 rounded-sm border border-border-soft px-3 py-2"
              >
                {t.lines.map((l) => (
                  <div key={l.label} className="contents">
                    <dt>{l.label}</dt>
                    <dd className="text-right font-mono text-text">{l.value}</dd>
                  </div>
                ))}
                <div className="col-span-2 mt-1 text-[10.5px] text-text-mute">
                  {t.quote?.fillSource === "pool"
                    ? "Priced by the market's own quoter and fee, like a real trade"
                    : "No pool yet — priced at the reference line with the market's ceiling fee, no price impact"}
                </div>
              </dl>
            )}
            {t.quote?.note && <p className="mt-1 text-[10.5px] text-text-mute">{t.quote.note}</p>}
          </div>
          {t.blocker && (
            <Banner tone="warn" className="mt-3" title="Can't paper trade this">
              {t.blocker}
            </Banner>
          )}
          {t.phase.kind === "error" && (
            <Banner tone="error" className="mt-3" title="Paper trade failed">
              {t.phase.message}
            </Banner>
          )}
          {t.readiness === "login" ? (
            <Button variant="primary" size="lg" className="mt-3 w-full" onClick={login}>
              Log in to paper trade
            </Button>
          ) : (
            <Button
              variant="primary"
              size="lg"
              className="mt-3 w-full"
              data-testid="place-paper-trade"
              aria-live="polite"
              aria-atomic="true"
              disabled={t.busy || t.readiness !== "ready"}
              onClick={() => {
                void t.place();
              }}
            >
              {t.busy
                ? "Recording…"
                : t.readiness === "waiting"
                  ? "Pricing…"
                  : `Place paper ${t.ticket.direction === "sell" ? "sell" : "buy"}`}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

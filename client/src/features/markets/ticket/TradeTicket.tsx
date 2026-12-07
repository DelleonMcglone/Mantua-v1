import { requestPortfolioTab } from "@/features/portfolio/portfolio-tab-request.ts";
import { useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { usdcRawToDollars } from "@/features/portfolio/live-balance-core.ts";
import { PaperTicket } from "./PaperTicket.tsx";
import { TicketModeToggle, type TicketMode } from "./TicketModeToggle.tsx";
import type { Side } from "../trade-ticket-core.ts";
import type { SlateEvent } from "../use-slate.ts";
import { TicketAmount } from "./TicketAmount.tsx";
import { TicketExecuted } from "./TicketExecuted.tsx";
import { TicketFunding } from "./TicketFunding.tsx";
import { TicketReview } from "./TicketReview.tsx";
import { TicketSides } from "./TicketSides.tsx";
import { TicketStatus } from "./TicketStatus.tsx";
import { TicketAction } from "./TicketAction.tsx";
import { useLegalAcceptance } from "@/features/legal/use-legal-acceptance.ts";
import { useTradeTicket } from "./use-trade-ticket.ts";

/**
 * The trade ticket (task 050): price tap → amount tap → Confirm. Buys and
 * sells before or during the game; the review block shows the hook's exact
 * fee; execution ends in an explicit "Trade executed" card; a short balance
 * offers Add funds inline. No chain vocabulary anywhere on it (T-005).
 *
 * Task 109 (D-145): a Real trade / Paper trade toggle above the sides.
 * Real is the default, so the three-tap budget holds; Paper swaps the
 * body for `PaperTicket` (virtual USDC, no signature). "Trade for real"
 * on a paper fill re-mounts the real ticket with the same side and amount
 * for a fresh quote and the user's own Confirm — never an automatic
 * conversion.
 */
export function TradeTicket({
  event,
  outcomeIndex,
  onPick,
  onViewPositions,
  initialDirection,
  initialAmount,
  initialMode = "real",
}: {
  event: SlateEvent;
  outcomeIndex: Side;
  onPick: (side: Side) => void;
  onViewPositions: () => void;
  initialDirection?: "buy" | "sell" | undefined;
  initialAmount?: string | undefined;
  initialMode?: TicketMode | undefined;
}) {
  const [mode, setMode] = useState<TicketMode>(initialMode);
  // A paper fill handed to the real ticket: a new key re-mounts it with
  // these as its initial values, so the quote is fresh and nothing carries.
  const [handoff, setHandoff] = useState<{
    direction: "buy" | "sell";
    amount: string;
    n: number;
  } | null>(null);

  if (mode === "paper") {
    return (
      <div
        data-testid="trade-ticket"
        className="rounded-md border border-border bg-panel-solid p-4"
      >
        <TicketModeToggle mode={mode} onChange={setMode} />
        <div className="mt-3">
          <PaperTicket
            event={event}
            outcomeIndex={outcomeIndex}
            onPick={onPick}
            onViewPaperPortfolio={() => {
              requestPortfolioTab("paper");
              onViewPositions();
            }}
            onTradeForReal={(direction, amount) => {
              setHandoff((h) => ({ direction, amount, n: (h?.n ?? 0) + 1 }));
              setMode("real");
            }}
            initialDirection={initialDirection}
          />
        </div>
        <p className="mt-3 text-[10.5px] leading-relaxed text-text-mute">
          Paper trades are simulated against the live market and settle from the final score. They
          spend no USDC, sign nothing, and never become real trades on their own.
        </p>
      </div>
    );
  }
  return (
    <RealTicket
      key={handoff ? `handoff-${String(handoff.n)}` : "real"}
      event={event}
      outcomeIndex={outcomeIndex}
      onPick={onPick}
      onViewPositions={onViewPositions}
      initialDirection={handoff?.direction ?? initialDirection}
      initialAmount={handoff?.amount ?? initialAmount}
      mode={mode}
      onMode={setMode}
    />
  );
}

function RealTicket({
  event,
  outcomeIndex,
  onPick,
  onViewPositions,
  initialDirection,
  initialAmount,
  mode,
  onMode,
}: {
  event: SlateEvent;
  outcomeIndex: Side;
  onPick: (side: Side) => void;
  onViewPositions: () => void;
  initialDirection?: "buy" | "sell" | undefined;
  initialAmount?: string | undefined;
  mode: TicketMode;
  onMode: (mode: TicketMode) => void;
}) {
  const { user } = usePrivy();
  const t = useTradeTicket({ event, outcomeIndex, initialDirection, initialAmount });
  const legal = useLegalAcceptance();
  const chosen = outcomeIndex === 0 ? event.home : event.away;
  const login = () => {
    window.dispatchEvent(new Event("mantua:open-login"));
  };
  const executed = t.ticket.step === "executed" && t.phase.kind === "done" ? t.phase : null;

  return (
    <div data-testid="trade-ticket" className="rounded-md border border-border bg-panel-solid p-4">
      <TicketModeToggle mode={mode} onChange={onMode} />
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <div>
          <p className="text-[12px] text-text-dim">
            {event.away.name} at {event.home.name}
          </p>
          <p className="text-[15px] font-semibold">{chosen.name}</p>
        </div>
        {t.authenticated && (
          <p data-testid="balance-line" className="text-[11px] text-text-dim">
            Balance <span className="font-mono text-text">{usdcRawToDollars(t.balanceRaw)}</span>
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

      {executed ? (
        <TicketExecuted
          calldata={executed.calldata}
          recorded={executed.recorded}
          direction={t.ticket.direction}
          teamName={chosen.name}
          onViewPositions={onViewPositions}
          onTradeAgain={() => {
            t.tap({ kind: "reset" });
          }}
        />
      ) : (
        <>
          <TicketAmount
            amount={t.ticket.amount}
            direction={t.ticket.direction}
            contractBalance={t.contractBalance}
            onTap={t.tap}
          />
          <TicketReview
            quote={t.quote}
            summary={t.summary}
            lines={t.lines}
            direction={t.ticket.direction}
            teamName={chosen.name}
            quoting={t.phase.kind === "quoting"}
          />
          {t.funding.open && (
            <TicketFunding
              walletAddress={user?.wallet?.address}
              onClose={t.funding.close}
              onSkip={t.funding.skip}
            />
          )}
          <TicketStatus
            phase={t.phase}
            error={t.error}
            earlier={t.earlier}
            onRetry={() => {
              t.tap({ kind: "reset" });
            }}
            onFund={t.confirm}
            onLogin={login}
          />
          <TicketAction
            readiness={t.readiness}
            busy={t.busy}
            direction={t.ticket.direction}
            legal={legal}
            onLogin={login}
            onConfirm={t.confirm}
          />
        </>
      )}

      <p className="mt-3 text-[10.5px] leading-relaxed text-text-mute">
        Trade before or during the game — trading closes when the game goes final. A winning
        contract pays $1; postponed or tied games settle both sides at 50¢. Trades are governed by
        the Terms of Use you accepted.
      </p>
    </div>
  );
}

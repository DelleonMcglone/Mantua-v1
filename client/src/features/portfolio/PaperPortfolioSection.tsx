import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { api } from "@/lib/api.ts";
import {
  paperTiles,
  positionStatusLine,
  splitPositions,
  signedUsd,
  usd,
} from "./paper-portfolio-core.ts";
import {
  refreshPaperPortfolio,
  usePaperPortfolio,
  type PaperPositionWire,
} from "./use-paper-portfolio.ts";
import { PaperLoopSettings } from "./PaperLoopSettings.tsx";

/**
 * Task 109 (D-145) — the paper portfolio on the profile page, rendered
 * apart from the real positions and the settled history above it and
 * titled as simulated. Starting capital, cash, equity, simulated P&L,
 * record and drawdown; open paper positions with a Close (a paper sell
 * of the whole balance); settled ones with their result; a two-step
 * Reset that starts over from a fresh wallet snapshot.
 */
export function PaperPortfolioSection() {
  const paper = usePaperPortfolio();
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy("start");
    setError(null);
    try {
      await paper.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the paper portfolio.");
    } finally {
      setBusy(null);
      setConfirmReset(false);
    }
  };

  const closePaper = async (p: PaperPositionWire) => {
    setBusy(p.id);
    setError(null);
    try {
      await api.post("/api/paper/trade", {
        providerEventId: p.providerEventId,
        outcomeIndex: p.outcomeIndex,
        direction: "sell",
        amount: p.contracts,
      });
      refreshPaperPortfolio();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not close the paper position.");
    } finally {
      setBusy(null);
    }
  };

  const view = paper.view;
  return (
    <section
      className="mt-3 rounded-md border border-border-soft px-4 py-3.5"
      data-testid="paper-portfolio"
    >
      <h3 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-text-mute">
        <FlaskConical className="h-3.5 w-3.5" /> Paper portfolio · simulated
      </h3>
      {view === undefined && (
        <p className="mt-1.5 text-[12.5px] text-text-dim">
          {paper.error ?? (paper.loading ? "Loading…" : "")}
        </p>
      )}
      {view === null && (
        <>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-text-dim">
            Test a thesis before committing USDC. Paper trades price off the same market as real
            ones, settle from the final score, and spend nothing. Your paper balance starts as a
            snapshot of your wallet&apos;s USDC (at least $100) and stays separate from it.
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2.5"
            disabled={busy === "start"}
            onClick={() => {
              void start();
            }}
          >
            {busy === "start" ? "Starting…" : "Start paper trading"}
          </Button>
          <p className="mt-1.5 text-[11px] text-text-mute">
            Or switch any trade ticket to Paper trade — the first one opens it.
          </p>
        </>
      )}
      {view && (
        <>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px] sm:grid-cols-3">
            {paperTiles(view.analytics).map((t) => (
              <div key={t.label}>
                <div className="text-[10.5px] uppercase tracking-wider text-text-mute">
                  {t.label}
                </div>
                <div
                  className={`font-mono ${
                    t.tone === "up" ? "text-green" : t.tone === "down" ? "text-yellow" : "text-text"
                  }`}
                >
                  {t.value}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[10.5px] text-text-mute">
            Started{" "}
            {view.portfolio.snapshotSource === "wallet"
              ? `from your wallet balance (${usd(view.portfolio.snapshotWalletUsdc ?? view.portfolio.startingUsdc)})`
              : `at the $${view.portfolio.startingUsdc.toFixed(0)} minimum`}{" "}
            on {new Date(view.portfolio.createdAt).toLocaleDateString()}.
            {view.analytics.agentBrier &&
              ` Agent Brier on ${String(view.analytics.agentBrier.n)} settled paper picks: ${view.analytics.agentBrier.score.toFixed(3)}.`}
          </p>

          <PositionsList
            positions={view.positions}
            busy={busy}
            onClose={(p) => {
              void closePaper(p);
            }}
          />

          {error && <p className="mt-2 text-[12px] text-red">{error}</p>}

          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-[10.5px] leading-relaxed text-text-mute">
              {view.analytics.disclaimer}
            </p>
          </div>
          <div className="mt-2 flex gap-2">
            {confirmReset ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="border-border-soft"
                  data-testid="paper-reset-confirm"
                  disabled={busy === "start"}
                  onClick={() => {
                    void start();
                  }}
                >
                  {busy === "start" ? "Resetting…" : "Yes, reset from a fresh snapshot"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setConfirmReset(false);
                  }}
                >
                  Keep it
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                data-testid="paper-reset"
                onClick={() => {
                  setConfirmReset(true);
                }}
              >
                Reset paper portfolio…
              </Button>
            )}
          </div>
        </>
      )}
      {view && (
        <PaperLoopSettings
          agentFillsToday={
            view.fills.filter(
              (f) =>
                f.actor === "agent" &&
                f.createdAt.slice(0, 10) === new Date().toISOString().slice(0, 10),
            ).length
          }
        />
      )}
    </section>
  );
}

function PositionsList({
  positions,
  busy,
  onClose,
}: {
  positions: PaperPositionWire[];
  busy: string | null;
  onClose: (p: PaperPositionWire) => void;
}) {
  const { open, done } = splitPositions(positions);
  if (positions.length === 0) {
    return (
      <p className="mt-2 text-[12.5px] leading-relaxed text-text-dim">
        No paper positions yet — switch a trade ticket to Paper trade, or ask your agent to paper
        trade a game.
      </p>
    );
  }
  const row = (p: PaperPositionWire, closable: boolean) => (
    <li
      key={p.id}
      className="rounded-sm border border-border-soft px-2.5 py-2 text-[12px]"
      data-testid="paper-position"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{p.outcomeLabel}</span>
        <span className="rounded-[3px] bg-chip px-1.5 py-0.5 font-mono text-[10px] uppercase text-text-mute">
          paper
        </span>
      </div>
      <div className="mt-0.5 flex items-center justify-between text-text-dim">
        <span className="font-mono">
          {closable ? `${p.contracts.toFixed(2)} contracts` : `cost ${usd(p.costUsdc)}`}
        </span>
        <span className="font-mono text-text">
          {closable
            ? p.markValueUsdc === null
              ? `cost ${usd(p.costUsdc)}`
              : `≈ ${usd(p.markValueUsdc)}`
            : p.settlementUsdc === null
              ? ""
              : `paid ${usd(p.settlementUsdc)}`}
        </span>
      </div>
      <div className="mt-0.5 flex items-center justify-between">
        <span className="text-[10px] text-text-mute">
          {positionStatusLine(p)}
          {closable && p.unrealizedPnlUsdc !== null && (
            <span
              className={`ml-2 font-mono ${p.unrealizedPnlUsdc >= 0 ? "text-green" : "text-yellow"}`}
            >
              {signedUsd(p.unrealizedPnlUsdc)}
            </span>
          )}
          {closable && <span className="ml-2">pays {usd(p.payoutIfWinUsdc)} if it wins</span>}
        </span>
        {closable && (
          <button
            type="button"
            aria-label={`Close paper position — sell ${p.contracts.toFixed(2)} ${p.outcomeLabel} paper contracts`}
            disabled={busy === p.id}
            onClick={() => {
              onClose(p);
            }}
            className="min-h-11 rounded-sm border border-border-soft px-3 py-0.5 text-[12px] text-text-dim hover:text-text cursor-pointer disabled:opacity-50 md:min-h-0 md:px-2 md:text-[10px]"
          >
            {busy === p.id ? "Closing…" : "Close (paper)"}
          </button>
        )}
      </div>
    </li>
  );
  return (
    <div className="mt-2 flex flex-col gap-2">
      {open.length > 0 && (
        <div>
          <div className="text-[11px] text-text-mute">Open · {String(open.length)}</div>
          <ul className="mt-1 flex flex-col gap-1.5">{open.map((p) => row(p, true))}</ul>
        </div>
      )}
      {done.length > 0 && (
        <div>
          <div className="text-[11px] text-text-mute">
            Settled and closed · {String(done.length)}
          </div>
          <ul className="mt-1 flex flex-col gap-1.5">
            {done.slice(0, 12).map((p) => row(p, false))}
          </ul>
        </div>
      )}
    </div>
  );
}

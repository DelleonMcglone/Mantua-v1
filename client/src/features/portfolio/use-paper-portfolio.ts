import { useCallback, useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { api } from "@/lib/api.ts";

/**
 * Task 109 (D-145) — the signed-in user's paper portfolio
 * (`GET /api/paper/portfolio`). `view` is `undefined` until the first
 * load, `null` when no portfolio exists yet. A paper fill anywhere in the
 * app dispatches `mantua:refresh-paper`, which reloads it.
 */
export const PAPER_REFRESH_EVENT = "mantua:refresh-paper";

export interface PaperPositionWire {
  id: string;
  providerEventId: string;
  league: string | null;
  outcomeIndex: number;
  outcomeLabel: string;
  eventStartsAt: string;
  marketId: string | null;
  contracts: number;
  costUsdc: number;
  entryPriceBps: number | null;
  status: "open" | "closed" | "settled" | "voided";
  realizedPnlUsdc: number;
  won: boolean | null;
  settlementUsdc: number | null;
  settledAt: string | null;
  markBps: number | null;
  markSource: "pool" | "venue" | "reference" | null;
  /** Whose price the position is opened, marked and exited at. */
  referenceSource?: "mantua" | "polymarket" | "kalshi" | "sportsbook";
  markValueUsdc: number | null;
  unrealizedPnlUsdc: number | null;
  payoutIfWinUsdc: number;
}

export interface PaperFillWire {
  id: string;
  positionId: string;
  providerEventId: string;
  outcomeIndex: number;
  outcomeLabel: string;
  direction: "buy" | "sell";
  usdc: number;
  contracts: number;
  fillPriceBps: number;
  referencePriceBps: number;
  feeUsdc: number;
  fillSource: "pool" | "venue" | "reference";
  priceImpactBps: number | null;
  actor: "user" | "agent";
  agentProbabilityBps: number | null;
  thesis: string | null;
  createdAt: string;
}

export interface PaperAnalyticsWire {
  startingUsdc: number;
  cashUsdc: number;
  openValueUsdc: number;
  equityUsdc: number;
  realizedPnlUsdc: number;
  unrealizedPnlUsdc: number;
  totalPnlUsdc: number;
  returnPct: number;
  openPositions: number;
  decided: number;
  wins: number;
  losses: number;
  voided: number;
  winRate: number | null;
  maxDrawdownUsdc: number;
  agentBrier: { n: number; score: number } | null;
  fills: number;
  disclaimer: string;
}

export interface PaperPortfolioWire {
  portfolio: {
    id: string;
    status: string;
    startingUsdc: number;
    cashUsdc: number;
    snapshotSource: string;
    snapshotWalletUsdc: number | null;
    createdAt: string;
  };
  positions: PaperPositionWire[];
  fills: PaperFillWire[];
  analytics: PaperAnalyticsWire;
}

type Wire = PaperPortfolioWire | { portfolio: null };

export function refreshPaperPortfolio(): void {
  window.dispatchEvent(new Event(PAPER_REFRESH_EVENT));
}

export function usePaperPortfolio(): {
  view: PaperPortfolioWire | null | undefined;
  loading: boolean;
  error: string | null;
  reload: () => void;
  /** Create the portfolio, or reset it deliberately (a fresh wallet snapshot). */
  reset: () => Promise<void>;
} {
  const { authenticated } = usePrivy();
  const [view, setView] = useState<PaperPortfolioWire | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    if (!authenticated) {
      // Logged out: no portfolio to show. Deferred so the effect never sets
      // state synchronously.
      void Promise.resolve().then(() => {
        setView(null);
      });
      return;
    }
    setLoading(true);
    api
      .get<Wire>("/api/paper/portfolio")
      .then((res) => {
        setView(res.portfolio === null ? null : res);
        setError(null);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not load the paper portfolio.");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [authenticated]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload flips `loading` on synchronously; the view itself lands in the promise handlers.
    reload();
    window.addEventListener(PAPER_REFRESH_EVENT, reload);
    return () => {
      window.removeEventListener(PAPER_REFRESH_EVENT, reload);
    };
  }, [reload]);

  const reset = useCallback(async () => {
    const res = await api.post<Wire>("/api/paper/portfolio", {});
    setView(res.portfolio === null ? null : res);
    refreshPaperPortfolio();
  }, []);

  return { view, loading, error, reload, reset };
}

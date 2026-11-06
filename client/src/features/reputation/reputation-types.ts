/**
 * Task 070 / AE-012 — the wire shape of `GET /api/agents/:handle`, as the
 * public page consumes it. Mirrors `server/src/routes/agents-public.ts`.
 */

export const LEDGER_MODES = ["simulated", "user_confirmed", "autonomous", "unattributed"] as const;
export type LedgerMode = (typeof LEDGER_MODES)[number];

export interface PublicTrade {
  txHash: string;
  marketId: string;
  direction: string;
  tokens: number;
  usdc: number;
  priceBps: number | null;
  mode: LedgerMode;
  at: string;
}

export interface PublicMarket {
  marketId: string;
  status: "resolved_win" | "resolved_loss" | "voided" | "open";
  modes: LedgerMode[];
  costUsd: number;
  proceedsUsd: number;
  payoutUsd: number;
  realizedPnlUsd: number | null;
  trades: number;
  resolvedAt: string | null;
  lastTradeAt: string;
}

export interface ModeTotals {
  trades: number;
  stakedUsd: number;
  realizedPnlUsd: number;
  markets: number;
}

/** Task 107 (D-143) — the owner's forecast record, separate from the trading ledger. */
export interface PublicForecastRecord {
  version: string;
  sample: {
    records: number;
    views: number;
    scoreable: number;
    pending: number;
    afterKickoff: number;
    voided: number;
    firstAt: string | null;
    latestAt: string | null;
  };
  quality: {
    n: number;
    brier: number | null;
    logLoss: number | null;
    calibrationErrorBps: number | null;
    bins: {
      fromBps: number;
      count: number;
      meanPredictedBps: number | null;
      hitRateBps: number | null;
    }[];
  };
  reference: {
    n: number;
    brier: number | null;
    logLoss: number | null;
    pairedBrierDiff: number | null;
    minDetectableDiff: number | null;
  };
  outcomes: { won: number; lost: number; pending: number; voided: number };
  provenance: {
    modelVersions: { modelVersion: string; views: number }[];
    sources: { source: string; views: number }[];
    actions: { action: string; rows: number }[];
  };
  limitations: string[];
}

export interface PublicAgent {
  handle: string;
  displayName: string;
  bio: string;
  walletAddress: string;
  platform: string;
  ledger: {
    digest: string;
    trades: PublicTrade[];
    markets: PublicMarket[];
    byMode: Record<LedgerMode, ModeTotals>;
    mixedMarkets: number;
    simulated: { count: number; executable: number; notionalUsd: number; latestAt: string | null };
    totals: { wins: number; losses: number; voided: number; trades: number; openMarkets: number };
  };
  metrics: {
    realizedPnlUsd: number;
    unrealizedPnlUsd: number;
    capitalDeployedUsd: number;
    roi: number | null;
    winRate: number | null;
    maxDrawdownUsd: number;
    maxDrawdownPct: number | null;
    exposure: { openCostUsd: number; markValueUsd: number; openMarkets: number };
    risk: {
      largestStakeUsd: number;
      largestStakeShare: number | null;
      largestLossUsd: number;
      profitFactor: number | null;
      avgStakeUsd: number;
    };
  };
  forecasts: PublicForecastRecord;
  marksAvailable: boolean;
  computedAt: string;
  posts: {
    id: string;
    template: string;
    marketId: string | null;
    text: string;
    postedAt: string;
    externalId: string | null;
  }[];
}

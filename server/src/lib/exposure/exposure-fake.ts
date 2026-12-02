/**
 * Task 024 — a hand-computed portfolio for tests. Anonymized: no real
 * account or position appears here.
 *
 *   g1 (BUF at home to MIA, week 12): 400 BUF for 204, and 100 MIA for 45
 *   g2 (PHI at home to DAL, week 12): 300 PHI for 150
 *   g3 (NYG at home to PHI, week 13): 200 PHI for 90
 */

import type { RiskSettings } from "../sizing/settings.ts";
import type { ExposurePosition } from "./types.ts";

export const AS_OF = Date.parse("2026-11-26T18:00:00Z");
export const CAPITAL = { equity: 10_000, cash: 9_511, available: 9_511 };

export const position = (
  over: Partial<ExposurePosition> & Pick<ExposurePosition, "contractId">,
): ExposurePosition => ({
  accountId: "paper-1",
  venue: "polymarket",
  gameId: "g1",
  teamKey: "nfl:BUF",
  opponentKey: "nfl:MIA",
  paysOnHome: true,
  week: "2026 week 12",
  kickoffMs: AS_OF + 3 * 86_400_000,
  contractType: "moneyline",
  callType: "Actionable",
  signal: "synthesis@v9",
  thesis: "none",
  settlementSource: "UMA optimistic oracle",
  factors: null,
  contracts: 100,
  cost: 50,
  exitValue: 50,
  stale: false,
  pending: false,
  tiePayout: 0.5,
  voidRefund: 0.5,
  openedAt: AS_OF - 3_600_000,
  ...over,
});

export const P1 = position({
  contractId: "buf",
  contracts: 400,
  cost: 204,
  exitValue: 220,
  voidRefund: 0.5,
  factors: [
    { factor: "quarterback", share: 0.75 },
    { factor: "rest", share: 0.25 },
  ],
});
export const P2 = position({
  contractId: "mia",
  teamKey: "nfl:MIA",
  opponentKey: "nfl:BUF",
  paysOnHome: false,
  contracts: 100,
  cost: 45,
  exitValue: 44,
  voidRefund: 0.44,
  callType: "none",
  signal: "none",
});
export const P3 = position({
  contractId: "phi-12",
  gameId: "g2",
  teamKey: "nfl:PHI",
  opponentKey: "nfl:DAL",
  contracts: 300,
  cost: 150,
  exitValue: 150,
  voidRefund: 0.49,
  factors: [{ factor: "quarterback", share: 1 }],
});
export const P4 = position({
  contractId: "phi-13",
  gameId: "g3",
  teamKey: "nfl:PHI",
  opponentKey: "nfl:NYG",
  paysOnHome: false,
  week: "2026 week 13",
  contracts: 200,
  cost: 90,
  exitValue: null,
  stale: true,
  voidRefund: 0.45,
  openedAt: AS_OF - 9 * 86_400_000,
});
export const PORTFOLIO = [P1, P2, P3, P4];

/** Task 018's default limits. */
export const LIMITS: RiskSettings = {
  mode: "sized",
  kellyFraction: 0.25,
  conservativePercentile: 25,
  totalKellyBudget: 0.1,
  maxPctPerPosition: 0.02,
  maxPctPerGame: 0.03,
  maxPctPerTeam: 0.05,
  maxPctPerDay: 0.1,
  maxPctPerWeek: 0.15,
  maxPctNflExposure: 0.25,
  minNetEvPerDollar: 0.02,
  allowThin: false,
  maxKellyStake: 0.1,
};

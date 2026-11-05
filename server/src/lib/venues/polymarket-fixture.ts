/**
 * Task 100 — shared test fixture for the venue ledger: one scheduled NFL
 * game (Jacksonville at Baltimore, Thursday 2026-11-05 20:15 ET, which is
 * already 2026-11-06 in UTC) and a clock placed relative to its kickoff.
 * Test-only; imported by the `polymarket-*.test.ts` files.
 */

import type { ProviderEvent } from "../sports/provider.ts";

export const KICKOFF = Date.parse("2026-11-06T01:15:00Z") / 1000;

export function ev(over: Partial<ProviderEvent> = {}): ProviderEvent {
  return {
    providerEventId: "401",
    league: "nfl",
    startsAt: KICKOFF,
    status: "scheduled",
    home: { providerId: "1", key: "nfl:BAL", name: "Baltimore Ravens", abbreviation: "BAL" },
    away: { providerId: "2", key: "nfl:JAC", name: "Jacksonville Jaguars", abbreviation: "JAX" },
    homeWinProbabilityBps: 7000,
    ...over,
  };
}

/** The clock `hoursBefore` hours before kickoff (negative = after). */
export const at = (hoursBefore: number): Date => new Date((KICKOFF - hoursBefore * 3600) * 1000);

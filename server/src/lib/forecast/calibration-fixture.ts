/**
 * Task 119 — settled games for the forecast-record tests.
 */
import { rec } from "./fixture.ts";
import type { ScoredRecord } from "./scoring.ts";

export const NOW = Date.parse("2026-12-10T05:00:00Z");
export const kick = (day: number) => new Date(Date.UTC(2026, 9, day, 17));

/** `n` settled games at one model probability, the home side winning `wins` of them. */
export function games(
  prefix: string,
  n: number,
  wins: number,
  over: Partial<ScoredRecord> = {},
): ScoredRecord[] {
  return Array.from({ length: n }, (_, i) =>
    rec({
      id: `${prefix}${String(i)}`,
      agentBps: 6500,
      referenceBookBps: 6000,
      outcome: i < wins ? 1 : 0,
      eventStartsAt: kick(1 + (i % 28)),
      ...over,
    }),
  );
}

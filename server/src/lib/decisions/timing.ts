/**
 * Task 033 — the one place the flow layer measures time: how long a step
 * or a page read took, for the load-time targets. Nothing else in the flow
 * layer does arithmetic.
 */

/** Load-time targets, milliseconds (95th percentile). */
export const TARGETS_MS = { step: 3_000, decisionView: 2_500, monitoring: 4_000 } as const;

/**
 * @param f the work to time
 * @returns its value and how long it took, in milliseconds
 */
export async function timed<T>(f: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const start = performance.now();
  const value = await f();
  return { value, ms: Math.round(performance.now() - start) };
}

/** @returns the start of a look-back window ending now, unix ms */
export const windowStart = (now: number, hours: number): number => now - hours * 3_600_000;

/** @returns the 95th percentile of durations, or null without any */
export function p95(ms: readonly number[]): number | null {
  const s = [...ms].sort((a, b) => a - b);
  return s.length ? (s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] ?? null) : null;
}

/**
 * Task 088 — equal-information pairing for the shadow report.
 *
 * A shadow row and a legacy view of the same game are compared fairly
 * only when they were formed close enough in time that neither side saw
 * inputs the other lacked (injury reports and records move through the
 * week; Elo's finals do not). The windows below are declared before any
 * paired game has settled and versioned so a change is visible as one.
 * Pure: the report supplies the pairs.
 */

export const ALIGNMENT_WINDOWS_VERSION = "2026-11-04.1";

/** Maximum |shadow − legacy| gap, in hours, for a pair to count as aligned. */
export const ALIGNMENT_WINDOW_HOURS: Readonly<Record<"t24" | "t1", number>> = {
  t24: 6,
  t1: 2,
};

export interface GapPair {
  checkpoint: string | null;
  /** shadow.createdAt − legacy.createdAt, hours; positive = legacy is older. */
  gapHours: number;
}

export interface AlignmentLine {
  checkpoint: string;
  pairs: number;
  aligned: number;
  windowHours: number | null;
  medianGapHours: number | null;
  p90GapHours: number | null;
}

export function gapHoursBetween(shadowCreatedAt: Date, legacyCreatedAt: Date): number {
  return (
    Math.round(((shadowCreatedAt.getTime() - legacyCreatedAt.getTime()) / 3_600_000) * 100) / 100
  );
}

export function alignmentWindowHours(checkpoint: string | null): number | null {
  if (checkpoint === "t24" || checkpoint === "t1") return ALIGNMENT_WINDOW_HOURS[checkpoint];
  return null;
}

/** Inside the checkpoint's window in either direction; an unknown checkpoint never aligns. */
export function isAligned(p: GapPair): boolean {
  const w = alignmentWindowHours(p.checkpoint);
  return w !== null && Math.abs(p.gapHours) <= w;
}

function quantile(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i];
}

/** Per checkpoint: how many pairs, how many inside the window, and the gap distribution. */
export function alignmentSummary(pairs: readonly GapPair[]): AlignmentLine[] {
  const by = new Map<string, GapPair[]>();
  for (const p of pairs) {
    const k = p.checkpoint ?? "unknown";
    by.set(k, [...(by.get(k) ?? []), p]);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([checkpoint, xs]) => {
      const gaps = xs.map((p) => p.gapHours).sort((a, b) => a - b);
      return {
        checkpoint,
        pairs: xs.length,
        aligned: xs.filter(isAligned).length,
        windowHours: alignmentWindowHours(checkpoint),
        medianGapHours: quantile(gaps, 0.5),
        p90GapHours: quantile(gaps, 0.9),
      };
    });
}

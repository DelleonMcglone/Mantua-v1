/**
 * Task 011 — the results excluded from the gate's claims, read from the
 * look-ahead audit: every (model, decision time) whose forecast changed
 * when data after the as_of was removed. The cause is the input whose
 * restoration brought the forecast back (docs/tasks/011-stage-1-gate.md,
 * "Look-ahead"). Pure.
 */

export interface LookaheadPair {
  gameId: string;
  decision: string;
  failed: string[];
  restoredBy: { snaps?: string[]; starters?: string[] };
}

export interface Exclusion {
  model: string;
  mode: string;
  reason: string;
}

export const MODE_OF: Record<string, string> = {
  report: "kickoff − 24 h",
  inactives: "kickoff − 1 h",
};

function cause(model: string, pairs: LookaheadPair[]): string {
  const snaps = pairs.some((p) => p.restoredBy.snaps?.includes(model));
  const starters = pairs.some((p) => p.restoredBy.starters?.includes(model));
  const parts = [
    snaps ? "the game's own snap counts" : "",
    starters ? "recorded starters, a proxy for the announced starter" : "",
  ].filter(Boolean);
  return parts.length ? parts.join("; ") : "unattributed";
}

export function exclusionsFrom(pairs: readonly LookaheadPair[]): Exclusion[] {
  const out: Exclusion[] = [];
  for (const decision of [...new Set(pairs.map((p) => p.decision))]) {
    const at = pairs.filter((p) => p.decision === decision);
    const mode = MODE_OF[decision] ?? decision;
    for (const model of [...new Set(at.flatMap((p) => p.failed))].sort()) {
      const hit = at.filter((p) => p.failed.includes(model));
      out.push({
        model,
        mode,
        reason: `look-ahead: ${cause(model, hit)} (${String(hit.length)} of ${String(at.length)} pairs at ${mode}: ${hit.map((p) => p.gameId).join(", ")})`,
      });
    }
  }
  return out;
}

export const excludedBy = (excl: readonly Exclusion[], model: string, mode: string) =>
  excl.find((e) => e.model === model && e.mode === mode);

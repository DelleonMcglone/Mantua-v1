/**
 * Task 033 — what a decision is, derived from its steps (pure): the step
 * kinds, the decision's status, the latest step of each kind, the next
 * step the flow offers, and the watchlist folded from its entries.
 */

export const STEP_KINDS = [
  "opened",
  "findings",
  "comparison",
  "call",
  "thesis",
  "scenarios",
  "size",
  "preview",
  "paper_order",
  "chat",
  "event",
  "settled",
  "review",
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export interface Step {
  at: number;
  kind: StepKind;
  actor: "user" | "mantua" | "chat";
  /** The task or module the step came from, e.g. "Task 020". */
  source: string;
  /** Ids the step rests on: result ids, preview ids, order ids, event ids. */
  ref: Record<string, unknown>;
  summary: string;
  durationMs: number | null;
}

/** The flow, in order: each step links to the next. */
export const FLOW: readonly StepKind[] = [
  "findings",
  "comparison",
  "call",
  "thesis",
  "scenarios",
  "preview",
  "paper_order",
];

/** @returns settled once the contract settled or the review is written, else open */
export const statusOf = (steps: readonly Step[]): "open" | "settled" =>
  steps.some((s) => s.kind === "settled" || s.kind === "review") ? "settled" : "open";

/** @returns the latest step of each kind */
export function latestByKind(steps: readonly Step[]): Partial<Record<StepKind, Step>> {
  const out: Partial<Record<StepKind, Step>> = {};
  for (const s of steps) out[s.kind] = s;
  return out;
}

/** @returns the first flow step not taken yet, or null when every step is done */
export function nextStep(steps: readonly Step[]): StepKind | null {
  const done = new Set(steps.map((s) => s.kind));
  return FLOW.find((k) => !done.has(k)) ?? null;
}

/** @returns the games and contracts on the watchlist now: the latest entry for each wins */
export function foldWatchlist(
  entries: readonly {
    action: "add" | "remove";
    gameId: string;
    contractId: string | null;
    at: number;
  }[],
) {
  const now = new Map<string, { gameId: string; contractId: string | null; since: number }>();
  for (const e of entries) {
    const k = `${e.gameId}|${e.contractId ?? ""}`;
    if (e.action === "add") now.set(k, { gameId: e.gameId, contractId: e.contractId, since: e.at });
    else now.delete(k);
  }
  return [...now.values()];
}

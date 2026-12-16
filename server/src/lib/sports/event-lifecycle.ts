/**
 * Track D2 — a game's extended lifecycle, off chain, read from its
 * revisions (Track D1), over the market contract's one-way machine
 * (OPEN → FROZEN → RESOLVED → SETTLED, or INVALID).
 *
 * The feeds give six statuses; ESPN reports a game stopped part-way
 * (STATUS_SUSPENDED) as `postponed`, the same word as a game that never
 * started. This module tells them apart from the history: a `postponed`
 * copy after the game was seen in progress, or with a score, is
 * `suspended`. Settlement voids `postponed` (`provider.ts` isVoidStatus,
 * pinned by the Track A rulebook digest), so a suspended game that later
 * resumes would be voided; every such case is marked for review here.
 *
 * Read-only: nothing here changes a status, a market or a settlement. Pure.
 */

export const LIFECYCLE_STATES = [
  "scheduled",
  "in_progress",
  "suspended",
  "postponed",
  "cancelled",
  "final",
] as const;
export type LifecycleState = (typeof LIFECYCLE_STATES)[number];

/** What each state means for a market on the game. */
export const ON_CHAIN: Readonly<
  Record<LifecycleState, { trading: "open" | "frozen_by_backstop"; settlement: string }>
> = {
  scheduled: { trading: "open", settlement: "wait" },
  in_progress: { trading: "open", settlement: "wait" },
  suspended: {
    trading: "frozen_by_backstop",
    settlement: "hold for a person: settlement would void it as postponed, but it may resume",
  },
  postponed: { trading: "frozen_by_backstop", settlement: "void (refund) under the rule set" },
  cancelled: { trading: "frozen_by_backstop", settlement: "void (refund) under the rule set" },
  final: { trading: "frozen_by_backstop", settlement: "resolve from the final score" },
};

export type TransitionKind = "normal" | "review";

/**
 * from → the states it may move to without a person looking. Anything not
 * listed is `review`. `final` and `cancelled` are absorbing: any move out of
 * them (a reopened final, a revived cancellation) needs a person.
 */
export const NORMAL_TRANSITIONS: Readonly<Record<LifecycleState, readonly LifecycleState[]>> = {
  scheduled: ["in_progress", "postponed", "cancelled", "final"],
  in_progress: ["final", "suspended", "cancelled"],
  suspended: ["in_progress", "final", "cancelled"],
  postponed: ["scheduled", "in_progress", "cancelled"],
  cancelled: [],
  final: [],
};

export interface RevisionLike {
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  observedAt: Date;
}

export interface LifecycleStep {
  at: Date;
  from: LifecycleState | null;
  to: LifecycleState;
  kind: TransitionKind;
  reason: string | null;
}

const KNOWN = new Set<string>(LIFECYCLE_STATES);

/**
 * The lifecycle of one game from its revisions (any order).
 * @returns each change of state, and of a final score, with whether it needs review
 */
export function lifecycleOf(revisions: readonly RevisionLike[]): {
  steps: LifecycleStep[];
  state: LifecycleState | null;
  needsReview: boolean;
} {
  const sorted = [...revisions].sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
  const steps: LifecycleStep[] = [];
  let state: LifecycleState | null = null;
  let started = false;
  let finalScore: string | null = null;
  for (const r of sorted) {
    const scored = (r.homeScore ?? 0) > 0 || (r.awayScore ?? 0) > 0;
    if (r.status === "in_progress" || r.status === "final") started = true;
    let to: LifecycleState;
    if (r.status === "postponed" && (started || scored)) to = "suspended";
    else if (KNOWN.has(r.status) && r.status !== "suspended") to = r.status as LifecycleState;
    else {
      steps.push({
        at: r.observedAt,
        from: state,
        to: state ?? "scheduled",
        kind: "review",
        reason: `unrecognised status ${r.status}`,
      });
      continue;
    }
    if (to !== state) {
      const normal = state === null || NORMAL_TRANSITIONS[state].includes(to);
      steps.push({
        at: r.observedAt,
        from: state,
        to,
        kind: normal && to !== "suspended" ? "normal" : "review",
        reason: !normal
          ? `${String(state)} → ${to} is not expected`
          : to === "suspended"
            ? "suspended: settlement reads it as postponed and would void it"
            : null,
      });
      state = to;
    }
    if (to === "final") {
      const score = `${String(r.homeScore)}-${String(r.awayScore)}`;
      if (finalScore !== null && score !== finalScore)
        steps.push({
          at: r.observedAt,
          from: "final",
          to: "final",
          kind: "review",
          reason: `final score changed ${finalScore} → ${score}`,
        });
      finalScore = score;
    }
  }
  return { steps, state, needsReview: steps.some((s) => s.kind === "review") };
}

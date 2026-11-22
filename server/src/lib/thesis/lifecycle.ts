/**
 * Task 021 — the life of a thesis.
 *
 *   draft → active        the user paper-trades or trades it
 *   draft or active → invalidated   an invalidation condition was met
 *                                   before kickoff (the call became Pass)
 *   invalidated → draft   the call came back before kickoff (new version)
 *   draft, active or invalidated → settled   the contract settled
 *   settled → reviewed    the review was written
 *
 * Every move is an appended event; nothing is edited. Pure.
 */

export const STATES = ["draft", "active", "invalidated", "settled", "reviewed"] as const;
export type State = (typeof STATES)[number];

const MOVES: Readonly<Record<State, readonly State[]>> = {
  draft: ["active", "invalidated", "settled"],
  active: ["invalidated", "settled"],
  invalidated: ["draft", "settled"],
  settled: ["reviewed"],
  reviewed: [],
};

/**
 * @param from the current state, or null before the first version
 * @param to the state asked for
 * @returns whether the move is allowed
 */
export function canMove(from: State | null, to: State): boolean {
  return from === null ? to === "draft" : MOVES[from].includes(to);
}

/**
 * Venue-gap recorder (owner sign-off 2026-12-07) — precondition 3 of
 * `docs/benchmarks/venue-gap-2026-12-08/pre-registration.md`: continuous
 * recording of Polymarket and Kalshi books for every NFL game from
 * kickoff − 48 h to kickoff (and a few hours of play, for the plan's
 * descriptive in-play lines).
 *
 * It runs the existing Task 012 feed once per venue, side by side, with
 * the settings below. Kalshi's feed exists only when `kalshi/gate.ts`
 * issues a permit; otherwise the recorder records Polymarket alone and
 * says why. Pure settings and planning here; the wiring is
 * `scripts/venue-gap-record.ts`.
 */

const HOUR = 3_600_000;

export const RECORDER = {
  /** The plan's window opens 48 h before kickoff. */
  beforeKickoffMs: 48 * HOUR,
  /** In-play books are kept for the plan's descriptive lines; a game lasts about 3.5 h. */
  afterKickoffMs: 4 * HOUR,
  /** Kalshi has no public stream: every followed book is polled this often. */
  kalshiRefreshMs: 10_000,
  /** Polymarket streams every change; REST confirms each book this often. */
  polymarketRefreshMs: 30_000,
  /** A changed book is stored at most this often per contract (Task 012's default is 5 min). */
  snapshotMinIntervalMs: 60_000,
} as const;

/**
 * The kickoff window to discover: games kicking off up to 48 h from now,
 * and games still in play.
 * @param now unix ms
 * @returns unix ms bounds on kickoff
 */
export function recorderWindow(now: number): { from: number; to: number } {
  return { from: now - RECORDER.afterKickoffMs, to: now + RECORDER.beforeKickoffMs };
}

/**
 * Whether a run starting now would record anything: some game's window
 * (kickoff − 48 h to kickoff + 4 h) overlaps the run.
 * @param kickoffs scheduled kickoffs, unix ms
 * @param now the run's start, unix ms
 * @param durationMs how long the run lasts
 * @returns true when at least one game's window overlaps the run
 */
export function worthRecording(kickoffs: readonly number[], now: number, durationMs: number) {
  return kickoffs.some(
    (k) => k - RECORDER.beforeKickoffMs <= now + durationMs && k + RECORDER.afterKickoffMs >= now,
  );
}

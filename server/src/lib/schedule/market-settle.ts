/**
 * How a market on a schedule league's game settles (D-183, phase 3).
 *
 * Pure. It reads one stored game and says what the resolution service
 * should do, in the same `SettlementAction` the NFL decision returns: wait,
 * void, or resolve with the winning outcome (0 home, 1 away, 2 draw).
 * `market-resolution.ts` calls it for every schedule-league market, and the
 * terms it applies are written down in `settlement-rules/rulebook.ts`
 * (Track A3); changing this file fails `rulebook.test.ts` until the rule
 * set is confirmed or its version bumped. A market's YES pays when
 * its own outcome is the winning one, so a soccer draw pays the Draw
 * market and settles both sides as NO.
 *
 * As for the NFL, every branch that is not a certain result waits. Waiting
 * costs a delay; a wrong resolution is permanent.
 *
 * What differs by sport:
 * - Soccer settles on 90 minutes plus stoppage time (the 013 rules: a
 *   game's market is that game's own result, never changed by extra time,
 *   a shootout or the other leg). The stored score of a game that went to
 *   extra time includes the extra-time goals, and in a two-legged tie the
 *   90-minute score need not be level. So a soccer game whose ending is
 *   anything but regular time is not settled here: it waits for a person.
 * - Every other sport plays until there is a winner, and its final score
 *   includes overtime and any shootout. A level final score there is not a
 *   result, it is bad data, so it waits. It never voids.
 * - A forfeit or any ending this file does not know waits for a person.
 */
import type { SettlementAction } from "../sports/ingest.ts";
import { DRAW_OUTCOME_INDEX } from "./market-plan.ts";

/** One stored game, as settlement needs it. */
export interface SettleGame {
  providerEventId: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  /** How the game ended when not in regular time ("Final/OT", "AET"). */
  finalDetail: string | null;
}

/** Endings that leave the final score as the result, outside soccer:
 *  overtime periods, a shootout, extra innings. */
const PLAYED_TO_A_WINNER = /^Final\/(\d*OT|SO|\d{1,2})$/i;

const whole = (n: number | null): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0;

/**
 * @param stale True when the stored row may be out of date (the league's
 *        last sync is older than the caller allows). Never settle on it.
 */
export function decideScheduleSettlement(
  game: SettleGame,
  sportId: string,
  stale: boolean,
): SettlementAction {
  // Review F-3: stale data decides nothing, a void included.
  if (stale) return { kind: "wait", reason: "stored game may be out of date; refusing to settle" };
  if (game.status === "cancelled" || game.status === "postponed") {
    return { kind: "void", providerEventId: game.providerEventId };
  }
  if (game.status !== "final") {
    return { kind: "wait", reason: `status is ${game.status}, not final` };
  }
  if (!whole(game.homeScore) || !whole(game.awayScore)) {
    return { kind: "wait", reason: "final without both scores" };
  }
  const ending = (game.finalDetail ?? "").trim();
  const level = game.homeScore === game.awayScore;

  if (sportId === "soccer") {
    if (ending !== "") {
      return {
        kind: "wait",
        reason: `ended "${ending}": the 90-minute result is not stored, needs review`,
      };
    }
    return {
      kind: "resolve",
      providerEventId: game.providerEventId,
      winningOutcomeIndex: level ? DRAW_OUTCOME_INDEX : game.homeScore > game.awayScore ? 0 : 1,
    };
  }

  if (ending !== "" && !PLAYED_TO_A_WINNER.test(ending)) {
    return { kind: "wait", reason: `ended "${ending}": needs review` };
  }
  if (level) return { kind: "wait", reason: "final score is level in a sport with no draw" };
  return {
    kind: "resolve",
    providerEventId: game.providerEventId,
    winningOutcomeIndex: game.homeScore > game.awayScore ? 0 : 1,
  };
}

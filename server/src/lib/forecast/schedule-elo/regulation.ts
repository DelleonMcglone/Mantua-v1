/**
 * Audit A-4 (2026-12-16): soccer markets settle on the 90-minute result,
 * but the feed's final score for a game that went to extra time or
 * penalties is the score after extra time. The 90-minute score is not
 * stored, so such a game's settling result is unknown here: it is left out
 * of scoring and out of the v2 model's inputs. Two-result sports settle on
 * the final score including overtime, so nothing is left out for them.
 * Pure.
 */
import { LEAGUE_ELO_PARAMS } from "./model.ts";

/** True for a league whose markets carry a draw (soccer). */
export function isThreeWayLeague(leagueId: string): boolean {
  const p = (LEAGUE_ELO_PARAMS as Record<string, { drawRate?: number } | undefined>)[leagueId];
  return p?.drawRate !== undefined;
}

/** The feed's ending words for a game decided after 90 minutes. */
const BEYOND_NINETY = /\b(aet|a\.e\.t|extra time|pen|pens|penalties|so)\b|pen/i;

/**
 * True when the game's settling (90-minute) result cannot be read from the
 * stored final: a soccer game whose ending says extra time or penalties.
 */
export function regulationResultUnknown(leagueId: string, finalDetail: string | null): boolean {
  if (!isThreeWayLeague(leagueId)) return false;
  if (finalDetail === null) return false;
  return BEYOND_NINETY.test(finalDetail.trim());
}

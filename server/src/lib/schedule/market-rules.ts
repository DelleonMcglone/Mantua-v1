/**
 * How a market on each sport would have to work, written down as data.
 *
 * NOTHING READS THIS TO OPEN, PRICE, CLOSE OR SETTLE A MARKET. It was
 * written before D-183 opened markets on the schedule leagues (behind
 * `SCHEDULE_MARKET_LEAGUES`) and its proposals were never adopted. The
 * terms actually in force are in `settlement-rules/rulebook.ts` (Track A3).
 * In particular the postponement proposal below (stay open up to 7 days)
 * is NOT what happens: `market-settle.ts` voids a postponed game's markets
 * at once. Changing that is the owner's decision. The facts of each sport
 * below are still accurate.
 *
 * Two kinds of field:
 * - Facts of the sport (can a game end level, what decides it then).
 * - Proposals for the owner (`proposed`): they are not approved and not in
 *   force. Each rule set says so with `approved: false`, and the test
 *   fails if one is flipped without the owner's decision being recorded.
 *
 * The one rule already decided applies to every sport: D-103, trading
 * continues in play and closes on the final (12 h backstop), never at the
 * scheduled start. The spec's "freeze at the scheduled start" conflicts
 * with it and is not adopted here.
 */
import type { SportSlug } from "./registry.ts";

export interface SportMarketRules {
  sport: SportSlug;
  /** False until the owner approves the proposals below. */
  approved: false;
  /** Fact: a game can end level in the result a market would settle on. */
  drawPossible: boolean;
  /** Fact: how a level game is decided, in the sport's own terms. */
  tieBreak: string;
  proposed: {
    /** Home/away, or home/draw/away. The contracts today are two-outcome. */
    outcomes: "two_way" | "three_way";
    /** What the settled result includes. */
    resultIncludes: string;
    /** What happens to a market when its game is postponed. */
    postponed: string;
    /** What happens when its game is cancelled or abandoned. */
    cancelled: string;
  };
  /** What must be true before a market on this sport could open. */
  blockers: string[];
}

const POSTPONED = "Stay open if the game is replayed within 7 days; otherwise void and refund.";
const CANCELLED = "Void and refund.";
const NO_MODEL = "No approved forecast for this sport (D-163 covers the NFL only).";

export const SPORT_MARKET_RULES: readonly SportMarketRules[] = [
  {
    sport: "football",
    approved: false,
    drawPossible: true,
    tieBreak:
      "NFL: one overtime period in the regular season, and a tie stands if it ends level. College: overtime until there is a winner.",
    proposed: {
      outcomes: "two_way",
      resultIncludes:
        "The final score including overtime. A tie settles as the NFL markets do today.",
      postponed: POSTPONED,
      cancelled: CANCELLED,
    },
    blockers: ["College football only: " + NO_MODEL, "College teams are keyed by provider id."],
  },
  {
    sport: "basketball",
    approved: false,
    drawPossible: false,
    tieBreak: "Overtime periods until there is a winner.",
    proposed: {
      outcomes: "two_way",
      resultIncludes: "The final score including overtime.",
      postponed: POSTPONED,
      cancelled: CANCELLED,
    },
    blockers: [NO_MODEL, "About 100 college games a day: liquidity would be spread thin."],
  },
  {
    sport: "baseball",
    approved: false,
    drawPossible: false,
    tieBreak: "Extra innings until there is a winner.",
    proposed: {
      outcomes: "two_way",
      resultIncludes:
        "The official result, including extra innings and a game called early once it is official.",
      postponed:
        "Void and refund if not played the same day: rainouts are common and a makeup can be a doubleheader.",
      cancelled: CANCELLED,
    },
    blockers: [NO_MODEL, "A suspended game resumed on a later date needs its own rule."],
  },
  {
    sport: "hockey",
    approved: false,
    drawPossible: false,
    tieBreak:
      "Overtime, then a shootout in the regular season; overtime until a goal in the playoffs.",
    proposed: {
      outcomes: "two_way",
      resultIncludes: "The final result including overtime and the shootout.",
      postponed: POSTPONED,
      cancelled: CANCELLED,
    },
    blockers: [NO_MODEL],
  },
  {
    sport: "soccer",
    approved: false,
    drawPossible: true,
    tieBreak:
      "League games end level. Knockout games go to extra time and penalties, or to a second leg.",
    proposed: {
      outcomes: "three_way",
      resultIncludes:
        "90 minutes plus stoppage time. Extra time and penalties are not included, so a knockout game can settle as a draw.",
      postponed: POSTPONED,
      cancelled: CANCELLED,
    },
    blockers: [
      NO_MODEL,
      "The contracts are two-outcome: a draw needs a third outcome, which is a contract change.",
      "The feed marks full time as the end of the game, with extra time as a separate status: settlement must read the 90-minute score.",
    ],
  },
];

export function sportMarketRules(sport: SportSlug): SportMarketRules | null {
  return SPORT_MARKET_RULES.find((r) => r.sport === sport) ?? null;
}

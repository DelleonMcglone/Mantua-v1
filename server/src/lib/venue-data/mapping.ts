/**
 * Task 012 (D-164) — map a venue contract to a canonical game (Task 001's
 * `canonical_games.game_id`) and to what its YES pays on, or send it to the
 * review queue with a reason and the raw wording. Pure.
 *
 * A contract is `mapped` only when every check passes: the game matches
 * the schedule (teams, kickoff within an hour), every wording sentence is
 * recognized, the wording is consistent with the market's line, the
 * contract's outcome label is one the wording pays on, and the wording is
 * either plain or an owner-approved template (`templates.ts`). Anything
 * else is `review`; the game and outcome are still filled in where known,
 * so the owner sees what the mapping would be.
 */

import { matchEvents, type MatchGame } from "../odds/game-match.ts";
import { teamKeyFromName } from "../odds/team-map.ts";
import type { MarketKind, VenueContract, VenueId } from "./model.ts";
import { approvalFor, type ApprovedTemplate } from "./templates.ts";
import { parseWording, type ContractOutcome, type WordingFlag } from "./wording.ts";

/** A kickoff further than this from the schedule's is a moved game: review. */
export const KICKOFF_TOLERANCE_MS = 60 * 60_000;

export type MappedOutcome =
  | { kind: "winner"; teamKey: string }
  | { kind: "spread"; teamKey: string; minMargin: number; yes: "cover" | "fail" }
  | { kind: "total"; threshold: number; yes: "over" | "under" };

export interface MappingResult {
  venue: VenueId;
  eventId: string;
  marketId: string;
  contractId: string;
  marketKind: MarketKind;
  outcomeLabel: string;
  status: "mapped" | "review";
  canonicalGameId: string | null;
  outcome: MappedOutcome | null;
  flags: WordingFlag[];
  reasons: string[];
  templateId: string;
  template: string;
  rawWording: string;
}

function toTeamKeys(o: ContractOutcome, keys: Record<string, string | null>): MappedOutcome | null {
  if (o.kind === "total") return o;
  const teamKey = keys[o.team] ?? null;
  if (teamKey === null) return null;
  return o.kind === "winner"
    ? { kind: "winner", teamKey }
    : { kind: "spread", teamKey, minMargin: o.minMargin, yes: o.yes };
}

/**
 * Map one contract.
 * @param c the venue contract
 * @param games the canonical schedule around the contract's kickoff
 * @param approved owner-approved wording templates
 * @returns the mapping, `mapped` or `review` with reasons
 */
export function mapContract(
  c: VenueContract,
  games: readonly MatchGame[],
  approved: readonly ApprovedTemplate[],
): MappingResult {
  const reasons: string[] = [];
  const m = matchEvents(
    [
      {
        providerEventId: c.eventId,
        homeTeamName: c.home.name,
        awayTeamName: c.away.name,
        commenceMs: c.startsAt ?? NaN,
      },
    ],
    games,
  ).at(0);
  const gameId = m?.status === "matched" ? m.canonicalGameId : null;
  if (c.startsAt === null) reasons.push("no_kickoff");
  else if (!m || m.status !== "matched") {
    const why = m?.detail["reason"];
    reasons.push(`game_${m?.status ?? "unmatched"}:${typeof why === "string" ? why : "unknown"}`);
  } else if (m.homeAwaySwapped) reasons.push("home_away_swapped");
  else if (Math.abs((m.kickoffDeltaMinutes ?? 0) * 60_000) > KICKOFF_TOLERANCE_MS) {
    reasons.push("kickoff_moved");
  }
  const w = parseWording(c.rawWording, {
    marketKind: c.marketKind,
    line: c.line,
    homeAlias: c.home.alias,
    awayAlias: c.away.alias,
  });
  if (w.unknown.length > 0) reasons.push("unrecognized_wording");
  reasons.push(...w.problems);
  const keys = {
    [c.home.alias]: teamKeyFromName(c.home.name),
    [c.away.alias]: teamKeyFromName(c.away.name),
  };
  const own = w.outcomes[c.outcomeLabel];
  const outcome = own ? toTeamKeys(own, keys) : null;
  if (!own) reasons.push("outcome_label_not_in_wording");
  else if (!outcome) reasons.push("unknown_team");
  if (
    !w.plain &&
    reasons.length === 0 &&
    !approvalFor(approved, c.venue, c.marketKind, w.templateId)
  ) {
    reasons.push("non_plain_template_not_approved");
  }
  return {
    venue: c.venue,
    eventId: c.eventId,
    marketId: c.marketId,
    contractId: c.contractId,
    marketKind: c.marketKind,
    outcomeLabel: c.outcomeLabel,
    status: reasons.length === 0 ? "mapped" : "review",
    canonicalGameId: gameId,
    outcome,
    flags: w.flags,
    reasons,
    templateId: w.templateId,
    template: w.template,
    rawWording: c.rawWording,
  };
}

/**
 * The owner's review queue: every contract not mapped, with its reasons and raw text.
 * @param results mapping results
 * @returns the reviewed ones, in input order
 */
export function reviewQueue(results: readonly MappingResult[]): MappingResult[] {
  return results.filter((r) => r.status === "review");
}

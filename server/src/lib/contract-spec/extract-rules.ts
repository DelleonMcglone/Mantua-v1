/**
 * Task 013 — the event definition and edge rules of a Polymarket NFL
 * contract, from its rules text, from the YES token's point of view. A
 * rule the text does not state is unknown, never defaulted.
 */

import type { VenueContract } from "../venue-data/model.ts";
import { known, unknown } from "./field.ts";
import type { ContractSpec, Payout } from "./model.ts";
import type { RulesFacts } from "./rules-text.ts";

const pays = (yes: number): Payout => ({ kind: "pays", yes });
const SILENT = "the rules text does not say";

function tie(c: VenueContract, r: RulesFacts): ContractSpec["edge"]["tie"] {
  if (c.marketKind === "total")
    return known({ kind: "not_applicable", reason: "settles on the combined score" }, "rules_text");
  if (c.marketKind === "moneyline")
    return r.tieHalf ? known(pays(0.5), "rules_text", "a tie resolves 50-50") : unknown(SILENT);
  if (!r.cover || !r.otherwiseTeam) return unknown("spread rules incomplete");
  // A tied game is a margin of 0, short of any cover, so "Otherwise" applies.
  return known(
    pays(c.outcomeLabel === r.cover.team ? 0 : 1),
    "rules_text",
    `a tie is not a win by ${String(r.cover.minMargin)}: "Otherwise" applies`,
  );
}

/**
 * The event and edge sections.
 * @param c the venue contract
 * @param r the facts read from its rules text
 * @param resultSource the API's resolution source, or null
 */
export function eventAndEdge(
  c: VenueContract,
  r: RulesFacts,
  resultSource: string | null,
): Pick<ContractSpec, "event" | "edge"> {
  const half = pays(0.5);
  const definition =
    r.definitions.length > 0
      ? known(
          `YES is "${c.outcomeLabel}". ${r.definitions.join(" ")}${r.otherwiseTeam ? ` Otherwise "${r.otherwiseTeam}".` : ""}`,
          "rules_text",
        )
      : unknown<string>("no recognised outcome sentence");
  return {
    event: {
      definition,
      overtimeIncluded: r.overtimeIncluded
        ? known(true, "rules_text", "Overtime is included if played.")
        : unknown(SILENT),
      resultSource: resultSource
        ? known(resultSource, "venue_api", "resolutionSource")
        : unknown("the API publishes no resolution source"),
    },
    edge: {
      tie: tie(c, r),
      postponement:
        r.noResultHalf && r.noResultDeadline
          ? known({ deadline: r.noResultDeadline, ifNotPlayed: half }, "rules_text")
          : unknown(SILENT),
      cancellation: r.noResultHalf
        ? known(half, "rules_text", "a cancelled game resolves 50-50")
        : unknown(SILENT),
      abandonment: r.noResultHalf
        ? known({ determinedResultStands: r.determinedStands, otherwise: half }, "rules_text")
        : unknown(SILENT),
      venueChange: unknown(SILENT),
      forfeit: unknown(SILENT),
      scoreCorrection: unknown(SILENT),
    },
  };
}

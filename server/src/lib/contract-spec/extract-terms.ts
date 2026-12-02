/**
 * Task 013 — the settlement and trading sections of a Polymarket contract
 * spec, from the Gamma API fields. What the API does not publish is
 * unknown; the venue's documentation alone does not make a field known
 * (only the owner's confirmation does).
 */

import type { VenueContract } from "../venue-data/model.ts";
import { known, unknown } from "./field.ts";
import type { ContractSpec } from "./model.ts";

const NOT_PUBLISHED = "not published by the venue API";

/**
 * @param c the venue contract with its API rules
 */
export function settlementAndTrading(
  c: VenueContract,
): Pick<ContractSpec, "settlement" | "trading"> {
  const a = c.apiRules;
  const halt = [
    a.clearBookOnStart === true ? "book cleared at game start" : null,
    a.inPlayDelaySeconds !== null
      ? `in-play orders delayed ${String(a.inPlayDelaySeconds)} s`
      : null,
  ].filter((x) => x !== null);
  return {
    settlement: {
      mechanism: a.resolutionMechanism
        ? known(
            `${a.resolutionMechanism}${a.resolvedBy ? ` (resolved by ${a.resolvedBy})` : ""}`,
            "venue_api",
            "resolutionMechanism, resolvedBy",
          )
        : unknown(NOT_PUBLISHED),
      challengeSeconds:
        a.challengeSeconds !== null
          ? known(a.challengeSeconds, "venue_api", "customLiveness")
          : unknown(NOT_PUBLISHED),
      dispute:
        a.oracleBondUsd !== null
          ? known(
              `bonded proposal and challenge; bond ${String(a.oracleBondUsd)} USD`,
              "venue_api",
              "umaBond",
            )
          : unknown(NOT_PUBLISHED),
      payoutPerContractUsd: unknown(
        "stated in the venue's documentation, not its API or rules text: needs the owner's confirmation",
      ),
      noOutcomeHandling:
        a.fallbackResolution === "equal_split"
          ? known("equal_split: each outcome pays half", "venue_api", "fallbackResolutionType")
          : a.fallbackResolution
            ? known(a.fallbackResolution, "venue_api", "fallbackResolutionType")
            : unknown(NOT_PUBLISHED),
      lateAfterHours: unknown(
        "the venue sets no settlement deadline: needs the owner's confirmation",
      ),
    },
    trading: {
      tickSize:
        c.tickSize !== null
          ? known(c.tickSize, "venue_api", "orderPriceMinTickSize")
          : unknown(NOT_PUBLISHED),
      minOrderSize:
        c.minOrderSize !== null
          ? known(c.minOrderSize, "venue_api", "orderMinSize")
          : unknown(NOT_PUBLISHED),
      maxOrderSize: unknown(NOT_PUBLISHED),
      positionLimit: unknown(NOT_PUBLISHED),
      haltRules:
        halt.length > 0
          ? known(halt.join("; "), "venue_api", "clearBookOnStart, secondsDelay")
          : unknown(NOT_PUBLISHED),
      lastTradingTime:
        a.endDate !== null
          ? known(
              new Date(a.endDate).toISOString(),
              "venue_api",
              "endDate: when the market may resolve, not a trading cut-off",
            )
          : unknown(NOT_PUBLISHED),
      feeScheduleRef: a.feeType
        ? known(a.feeType, "venue_api", "feeType; see docs/venues/polymarket-settlement.md")
        : unknown(NOT_PUBLISHED),
    },
  };
}

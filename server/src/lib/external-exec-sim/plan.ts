/**
 * The seam between the router (EXEC-04) and the executor (EXEC-05):
 * gathering what the router compares from the simulated venues, and
 * turning a routed plan into one independent order intent per leg.
 * SIMULATION ONLY.
 */

import type { OrderIntent } from "./order-log.ts";
import type { RouteDecision, RouterVenueInput } from "./router.ts";
import type { VenueExecutionAdapter } from "./types.ts";

/**
 * Ask each venue for its quote and balances.
 * @param venues the simulated venues
 * @param contractId the contract to quote
 * @returns the router's inputs, and the venues that could not be read (they are simply not routed to)
 */
export async function gatherVenueInputs(
  venues: readonly VenueExecutionAdapter[],
  contractId: string,
): Promise<{ inputs: RouterVenueInput[]; unavailable: { venueId: string; reason: string }[] }> {
  const inputs: RouterVenueInput[] = [];
  const unavailable: { venueId: string; reason: string }[] = [];
  for (const v of venues) {
    const q = await v.getQuote(contractId);
    if (!q.ok) {
      unavailable.push({ venueId: v.venueId, reason: `quote: ${q.error}` });
      continue;
    }
    const b = await v.getBalances();
    if (!b.ok) {
      unavailable.push({ venueId: v.venueId, reason: `balances: ${b.error}` });
      continue;
    }
    inputs.push({
      quote: q.value,
      freeCashMicro: b.value.cashMicro - b.value.reservedCashMicro,
      freePositionContracts:
        (b.value.positions[contractId] ?? 0n) - (b.value.reservedPositions[contractId] ?? 0n),
    });
  }
  return { inputs, unavailable };
}

/**
 * One order intent per leg. Each leg has its own idempotency key
 * (`<baseKey>:<venueId>`), its own limit and its own expiry: the legs are
 * independent orders and nothing makes them fill together.
 * @param d a routed decision
 * @param baseKey the caller's idempotency key for the whole decision
 * @param userEligible the same flag the router was given
 * @returns the intents; empty for a no-trade decision
 */
export function intentsFor(
  d: RouteDecision,
  baseKey: string,
  userEligible: boolean | null | undefined,
): OrderIntent[] {
  if (d.kind !== "route") return [];
  return d.legs.map((l) => ({
    key: `${baseKey}:${l.venueId}`,
    venueId: l.venueId,
    contractId: l.contractId,
    side: l.side,
    qty: l.qty,
    limitPriceMicro: l.limitPriceMicro,
    tif: l.tif,
    validUntil: l.validUntil,
    userEligible,
  }));
}

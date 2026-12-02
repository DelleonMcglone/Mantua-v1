/**
 * Where a game is played, as the feed says (weather, 2026-11-29).
 *
 * These types live here and NOT in provider.ts on purpose. provider.ts is
 * inside the import closure that the frozen model versions hash
 * (lib/vault/freeze.ts): any edit to it, even a type, changes the version
 * every live forecast is recorded under. PR #310 added these fields there
 * and did exactly that (fixed 2026-11-30). frozen-versions.test.ts now
 * fails when a frozen closure changes.
 */

import type { ProviderEvent } from "./provider.ts";

export interface ProviderVenue {
  name: string | null;
  /** The feed's own indoor flag; null when it did not say. */
  indoor: boolean | null;
  neutralSite: boolean;
}

/** A provider event with its venue. The weather reader needs it: a
 *  neutral-site game is not at the home team's stadium. */
export type VenueEvent = ProviderEvent & { venue?: ProviderVenue };

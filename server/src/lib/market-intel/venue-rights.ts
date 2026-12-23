/**
 * MKT-04 — may a venue's prices be used in a comparison shown to a user?
 * A read-only view over the two existing rights records; it grants
 * nothing and records nothing.
 *
 * A venue is usable only when ALL hold (default deny):
 *  - it maps to a source in the data-source registry;
 *  - `rights-registry.ts` authorizes `display` for the source;
 *  - `rights.ts` does not answer commercial use with `prohibited` or
 *    `unknown` (a comparison inside the product is a commercial use);
 *  - when a model provider is named, the source is authorized for
 *    external inference to it.
 *
 * `permitted_with_conditions` is usable and says so. Anything else is
 * `restricted`: the caller shows the venue with that label and no prices.
 */

import { rightsFor, type RightsDecision } from "../data-sources/rights.ts";
import { permissionFor, type Permission } from "../data-sources/rights-registry.ts";

/** Venue id (venue-data `VenueId`) → data-source registry id. */
export const VENUE_SOURCE: Readonly<Partial<Record<string, string>>> = {
  polymarket: "polymarket-intl",
  kalshi: "kalshi",
};

export interface RightsReader {
  display(source: string): Permission;
  commercial(source: string): { decision: RightsDecision; basis: string } | null;
  inference(source: string, destination: string): Permission;
}

/** The registries as they stand. */
export const REGISTRY_RIGHTS: RightsReader = {
  display: (source) => permissionFor(source, "display"),
  commercial: (source) => rightsFor(source)?.commercial_use ?? null,
  inference: (source, destination) => permissionFor(source, "external_inference", destination),
};

export interface VenueRights {
  venue: string;
  source: string | null;
  usable: boolean;
  label: "permitted" | "permitted_with_conditions" | "restricted";
  /** Why it is restricted, or the conditions it is usable under. */
  reasons: string[];
}

/**
 * @param venue the venue id
 * @param options a model provider the result will be sent to (checked only when given), and the rights reader (the registries by default)
 * @returns whether the venue's prices may be used, with the reasons
 */
export function venueRights(
  venue: string,
  options: { inferenceDestination?: string; reader?: RightsReader } = {},
): VenueRights {
  const reader = options.reader ?? REGISTRY_RIGHTS;
  const source = VENUE_SOURCE[venue] ?? null;
  if (source === null)
    return {
      venue,
      source,
      usable: false,
      label: "restricted",
      reasons: ["venue has no entry in the data-source registry"],
    };
  const denied: string[] = [];
  const conditions: string[] = [];
  const display = reader.display(source);
  if (display !== "authorized") denied.push(`display is ${display} for ${source}`);
  const commercial = reader.commercial(source);
  if (commercial === null) denied.push(`no rights record for ${source}`);
  else if (commercial.decision === "prohibited" || commercial.decision === "unknown")
    denied.push(`commercial use is ${commercial.decision} for ${source} (${commercial.basis})`);
  else if (commercial.decision === "restricted")
    conditions.push(`commercial use has conditions for ${source} (${commercial.basis})`);
  if (options.inferenceDestination !== undefined) {
    const p = reader.inference(source, options.inferenceDestination);
    if (p !== "authorized")
      denied.push(`sending to ${options.inferenceDestination} is ${p} for ${source}`);
  }
  if (denied.length > 0)
    return { venue, source, usable: false, label: "restricted", reasons: denied };
  return {
    venue,
    source,
    usable: true,
    label: conditions.length > 0 ? "permitted_with_conditions" : "permitted",
    reasons: conditions,
  };
}

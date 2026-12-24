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
 *  - the caller has said where the result goes: a model provider, for
 *    which the source must be authorized for external inference, or
 *    `null`, an explicit statement that it goes to no model provider.
 *    Saying nothing is a denial, so the check cannot be left out by
 *    omission (review MI-2).
 *
 * The same checks run for a reference price's source (`sourceRights`,
 * review MI-1).
 *
 * Every answer is read against an allow-list: only `authorized`, and for
 * commercial use only `approved` or `restricted`, lets a source through.
 * A reader that answers anything else, answers nothing, or throws is a
 * denial with a fixed reason. An id the registry does not know is never
 * repeated in the result, and no denial names its source: the reasons are
 * shown where the source may not be.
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
  /** Whether the id is a source of the data-source registry. Anything but `true` is a denial. */
  known(source: string): boolean;
  display(source: string): Permission;
  commercial(source: string): { decision: RightsDecision; basis: string } | null;
  inference(source: string, destination: string): Permission;
}

/** The registries as they stand. */
export const REGISTRY_RIGHTS: RightsReader = {
  known: (source) => rightsFor(source) !== undefined,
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

export const UNKNOWN_SOURCE = "the source is not in the data-source registry";
export const CHECK_FAILED = "the rights check could not be completed";
const WORDS = new Set(["authorized", "unverified", "suspended", "prohibited", "unknown"]);
/** A registry answer as a word; anything that is not one of the registry's words is not repeated. */
const word = (x: unknown): string =>
  typeof x === "string" && WORDS.has(x) ? x : "not a known answer";

export interface RightsOptions {
  /**
   * The model provider the result is sent to, or `null` when it is sent to
   * none. Required: leaving it out (a caller without types) is a denial.
   */
  inferenceDestination: string | null;
  /** The rights reader; the registries by default. */
  reader?: RightsReader;
}

export interface SourceCheck {
  source: string | null;
  usable: boolean;
  label: VenueRights["label"];
  /** Why it is restricted, or the conditions it is usable under. */
  reasons: string[];
}

/**
 * The checks for one data-source registry id.
 * @param source the registry id; null or empty is a denial
 * @param options where the result goes, and the rights reader
 * @returns whether the source's prices may be used, with the reasons
 */
export function sourceRights(source: string | null, options: RightsOptions): SourceCheck {
  // A caller without types may pass nothing at all: that is a denial too.
  const raw: unknown = options;
  const given = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<RightsOptions>;
  const reader = given.reader ?? REGISTRY_RIGHTS;
  const destination = given.inferenceDestination;
  if (typeof source !== "string" || source.trim() === "")
    return {
      source: null,
      usable: false,
      label: "restricted",
      reasons: ["no data-source registry id"],
    };
  // An id the registry does not know is not repeated: it is whatever the caller was handed.
  const isKnown = (): boolean => {
    try {
      if (typeof (reader as Partial<RightsReader>).known !== "function") return false;
      const answer: unknown = reader.known(source);
      return answer === true;
    } catch {
      return false;
    }
  };
  if (!isKnown())
    return {
      source: null,
      usable: false,
      label: "restricted",
      reasons: [UNKNOWN_SOURCE],
    };
  const denied: string[] = [];
  const conditions: string[] = [];
  try {
    const display: unknown = reader.display(source);
    if (display !== "authorized") denied.push(`display is ${word(display)}`);
    const commercial: unknown = reader.commercial(source);
    const record =
      typeof commercial === "object" && commercial !== null
        ? (commercial as { decision?: unknown; basis?: unknown })
        : null;
    const basis = typeof record?.basis === "string" ? ` (${record.basis})` : "";
    // Allow-list: only `approved`, or `restricted` with its conditions, lets the source through.
    if (record === null) denied.push("no rights record for the source");
    else if (record.decision === "restricted")
      conditions.push(`commercial use has conditions for ${source}${basis}`);
    else if (record.decision !== "approved")
      denied.push(`commercial use is ${word(record.decision)}`);
    if (destination === undefined)
      denied.push("where the result is sent (a model provider, or none) was not declared");
    else if (destination !== null && (typeof destination !== "string" || destination.trim() === ""))
      denied.push("the model provider the result is sent to is not named");
    else if (destination !== null) {
      const p: unknown = reader.inference(source, destination);
      if (p !== "authorized") denied.push(`sending to ${destination} is ${word(p)}`);
    }
  } catch {
    // The error's own text is not repeated.
    return { source, usable: false, label: "restricted", reasons: [CHECK_FAILED] };
  }
  if (denied.length > 0) return { source, usable: false, label: "restricted", reasons: denied };
  return {
    source,
    usable: true,
    label: conditions.length > 0 ? "permitted_with_conditions" : "permitted",
    reasons: conditions,
  };
}

/**
 * @param venue the venue id
 * @param options where the result goes (a model provider, or null for none), and the rights reader (the registries by default)
 * @returns whether the venue's prices may be used, with the reasons
 */
export function venueRights(venue: string, options: RightsOptions): VenueRights {
  // Own keys only: "constructor" or "__proto__" is not a venue (review MI-10).
  const source = Object.hasOwn(VENUE_SOURCE, venue) ? (VENUE_SOURCE[venue] ?? null) : null;
  if (typeof source !== "string")
    return {
      venue,
      source: null,
      usable: false,
      label: "restricted",
      reasons: ["venue has no entry in the data-source registry"],
    };
  return { venue, ...sourceRights(source, options) };
}

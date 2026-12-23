/**
 * US jurisdiction policy (age gating spec, section 3). Pure.
 *
 * This file names the jurisdictions; it classifies none of them. A status
 * comes only from a recorded `jurisdiction_policies` row, and a jurisdiction
 * with no row in force is UNREVIEWED, which denies live trading. Anywhere
 * not listed here (every non-US location) is unsupported.
 */
import { BASE_MIN_AGE } from "./attestation.ts";

/** The 50 states, the District of Columbia and the five inhabited territories. */
export const US_JURISDICTIONS = {
  "US-AL": "Alabama",
  "US-AK": "Alaska",
  "US-AZ": "Arizona",
  "US-AR": "Arkansas",
  "US-CA": "California",
  "US-CO": "Colorado",
  "US-CT": "Connecticut",
  "US-DE": "Delaware",
  "US-DC": "District of Columbia",
  "US-FL": "Florida",
  "US-GA": "Georgia",
  "US-HI": "Hawaii",
  "US-ID": "Idaho",
  "US-IL": "Illinois",
  "US-IN": "Indiana",
  "US-IA": "Iowa",
  "US-KS": "Kansas",
  "US-KY": "Kentucky",
  "US-LA": "Louisiana",
  "US-ME": "Maine",
  "US-MD": "Maryland",
  "US-MA": "Massachusetts",
  "US-MI": "Michigan",
  "US-MN": "Minnesota",
  "US-MS": "Mississippi",
  "US-MO": "Missouri",
  "US-MT": "Montana",
  "US-NE": "Nebraska",
  "US-NV": "Nevada",
  "US-NH": "New Hampshire",
  "US-NJ": "New Jersey",
  "US-NM": "New Mexico",
  "US-NY": "New York",
  "US-NC": "North Carolina",
  "US-ND": "North Dakota",
  "US-OH": "Ohio",
  "US-OK": "Oklahoma",
  "US-OR": "Oregon",
  "US-PA": "Pennsylvania",
  "US-RI": "Rhode Island",
  "US-SC": "South Carolina",
  "US-SD": "South Dakota",
  "US-TN": "Tennessee",
  "US-TX": "Texas",
  "US-UT": "Utah",
  "US-VT": "Vermont",
  "US-VA": "Virginia",
  "US-WA": "Washington",
  "US-WV": "West Virginia",
  "US-WI": "Wisconsin",
  "US-WY": "Wyoming",
  "US-AS": "American Samoa",
  "US-GU": "Guam",
  "US-MP": "Northern Mariana Islands",
  "US-PR": "Puerto Rico",
  "US-VI": "U.S. Virgin Islands",
} as const;

export type JurisdictionCode = keyof typeof US_JURISDICTIONS;
export const JURISDICTION_CODES = Object.keys(US_JURISDICTIONS) as JurisdictionCode[];

export function isJurisdictionCode(value: unknown): value is JurisdictionCode {
  return typeof value === "string" && Object.hasOwn(US_JURISDICTIONS, value);
}

/** The product a policy row covers. One today: Mantua's sports event contracts. */
export const PRODUCTS = ["sports_event_contracts"] as const;
export type Product = (typeof PRODUCTS)[number];
export const DEFAULT_PRODUCT: Product = "sports_event_contracts";

export function isProduct(value: unknown): value is Product {
  return typeof value === "string" && (PRODUCTS as readonly string[]).includes(value);
}

export const POLICY_STATUSES = ["ALLOWED", "RESTRICTED", "UNREVIEWED", "SUSPENDED"] as const;
export type PolicyStatus = (typeof POLICY_STATUSES)[number];

export const AGE_ASSURANCE_METHODS = ["self_attestation", "additional_verification"] as const;
export type AgeAssurance = (typeof AGE_ASSURANCE_METHODS)[number];

/** The fields of a recorded policy row that a decision reads. */
export interface PolicyRecord {
  policyVersion: number;
  jurisdiction: string;
  product: string;
  status: string;
  minAge: number;
  ageAssurance: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

export interface PolicyInForce {
  jurisdiction: JurisdictionCode;
  product: Product;
  status: PolicyStatus;
  minAge: number;
  ageAssurance: AgeAssurance;
  /** Null when no recorded row is in force (the UNREVIEWED default). */
  policyVersion: number | null;
}

function knownStatus(value: string): value is PolicyStatus {
  return (POLICY_STATUSES as readonly string[]).includes(value);
}

/**
 * The policy in force for one jurisdiction and product at `now`: the newest
 * recorded row that has taken effect. Fails closed everywhere:
 *   no row yet, or none in effect           UNREVIEWED
 *   the newest row in effect has lapsed     UNREVIEWED (an older row is never revived)
 *   a status or method this code doesn't know   UNREVIEWED / additional verification
 */
export function policyInForce(
  rows: readonly PolicyRecord[],
  jurisdiction: JurisdictionCode,
  product: Product,
  now: Date,
): PolicyInForce {
  const unreviewed: PolicyInForce = {
    jurisdiction,
    product,
    status: "UNREVIEWED",
    minAge: BASE_MIN_AGE,
    ageAssurance: "self_attestation",
    policyVersion: null,
  };
  const inEffect = rows
    .filter(
      (r) =>
        r.jurisdiction === jurisdiction &&
        r.product === product &&
        r.effectiveFrom.getTime() <= now.getTime(),
    )
    .sort((a, b) => b.policyVersion - a.policyVersion);
  const newest = inEffect.at(0);
  if (!newest) return unreviewed;
  const lapsed = newest.effectiveTo !== null && newest.effectiveTo.getTime() <= now.getTime();
  return {
    jurisdiction,
    product,
    status: lapsed || !knownStatus(newest.status) ? "UNREVIEWED" : newest.status,
    minAge: Math.max(newest.minAge, BASE_MIN_AGE),
    ageAssurance:
      newest.ageAssurance === "self_attestation" ? "self_attestation" : "additional_verification",
    policyVersion: newest.policyVersion,
  };
}

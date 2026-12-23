/**
 * The eligibility decision (age gating spec, sections 5 and 6). Pure.
 *
 * One function answers "may this user do this now?" from four recorded
 * inputs: the age attestation, the physical-location evidence, the
 * jurisdiction policy and any extra verification the policy demands. It
 * allows only when every input it needs is present, current and passing;
 * anything missing, stale, unknown or unavailable is a denial with a
 * reason code. Nothing here reads a browser flag.
 *
 * Phases 1 to 3 build this and record its answers. Nothing calls it from
 * the trading paths yet (phase 5), and the location provider in force is
 * the deny-all default (`location.ts`), so every live-trading answer today
 * is a denial.
 */
import { BASE_MIN_AGE, type AttestationStanding } from "./attestation.ts";
import {
  isJurisdictionCode,
  policyInForce,
  type PolicyRecord,
  type Product,
} from "./jurisdictions.ts";

export const ELIGIBILITY_ACTIONS = ["research", "paper_trading", "live_trading"] as const;
export type EligibilityAction = (typeof ELIGIBILITY_ACTIONS)[number];

/** Physical-location evidence from a geolocation compliance provider,
 *  bound to one user and one session, valid for a short time. */
export interface LocationEvidence {
  /** The provider's reference for the check. Stored; the coordinates are not. */
  ref: string;
  userId: string;
  sessionId: string | null;
  /** "US-CA" style code, or whatever the provider reports for anywhere else. */
  jurisdiction: string;
  expiresAt: Date;
  /** False when the provider flagged a VPN, proxy, spoofing, emulation,
   *  conflicting signals or an ambiguous border. */
  trusted: boolean;
}

/** Where a policy-required extra check (age, identity, sanctions) stands. */
export const VERIFICATION_STATUSES = [
  "NOT_REQUIRED",
  "NOT_STARTED",
  "PENDING",
  "PASSED",
  "FAILED",
  "EXPIRED",
  "REVIEW_REQUIRED",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export type ReasonCode =
  | "OK"
  | "AGE_ATTESTATION_MISSING"
  | "AGE_ATTESTATION_DECLINED"
  | "AGE_ATTESTATION_OUTDATED"
  | "AGE_ATTESTATION_INVALIDATED"
  | "AGE_UNDERAGE"
  | "AGE_THRESHOLD_NOT_MET"
  | "LOCATION_UNAVAILABLE"
  | "LOCATION_NOT_BOUND"
  | "LOCATION_EXPIRED"
  | "LOCATION_UNTRUSTED"
  | "JURISDICTION_UNSUPPORTED"
  | "JURISDICTION_UNREVIEWED"
  | "JURISDICTION_RESTRICTED"
  | "JURISDICTION_SUSPENDED"
  | "VERIFICATION_INCOMPLETE";

export interface DecisionInput {
  action: EligibilityAction;
  userId: string;
  sessionId: string | null;
  attestation: AttestationStanding;
  /** Null when no evidence could be obtained, for any reason. */
  location: LocationEvidence | null;
  policies: readonly PolicyRecord[];
  product: Product;
  /** The user's standing on the extra check; ignored unless the policy needs it. */
  verification: { status: VerificationStatus; ref: string | null };
  now: Date;
}

export interface Decision {
  allowed: boolean;
  reasonCode: ReasonCode;
  jurisdiction: string | null;
  policyVersion: number | null;
  geolocationRef: string | null;
  verificationRef: string | null;
}

const AGE_REASON = {
  missing: "AGE_ATTESTATION_MISSING",
  declined: "AGE_ATTESTATION_DECLINED",
  outdated: "AGE_ATTESTATION_OUTDATED",
  invalidated: "AGE_ATTESTATION_INVALIDATED",
  underage: "AGE_UNDERAGE",
} as const;

function deny(reasonCode: ReasonCode, extra: Partial<Decision> = {}): Decision {
  return {
    allowed: false,
    reasonCode,
    jurisdiction: null,
    policyVersion: null,
    geolocationRef: null,
    verificationRef: null,
    ...extra,
  };
}

export function decideEligibility(input: DecisionInput): Decision {
  const { attestation, location, now } = input;

  // Every authenticated tier needs a valid declaration at the base age.
  if (attestation.state !== "valid") return deny(AGE_REASON[attestation.state]);
  if ((attestation.confirmedThreshold ?? 0) < BASE_MIN_AGE) return deny("AGE_THRESHOLD_NOT_MET");

  // Research and simulated trading stop here: they need the declaration,
  // not a location. Whether they are offered in a given place is a
  // separate legal question the spec leaves to counsel.
  if (input.action !== "live_trading") {
    return { ...deny("OK"), allowed: true };
  }

  if (location === null) return deny("LOCATION_UNAVAILABLE");
  const seen = { geolocationRef: location.ref };
  if (location.userId !== input.userId) return deny("LOCATION_NOT_BOUND", seen);
  if (location.sessionId !== null && location.sessionId !== input.sessionId) {
    return deny("LOCATION_NOT_BOUND", seen);
  }
  if (location.expiresAt.getTime() <= now.getTime()) return deny("LOCATION_EXPIRED", seen);
  if (!location.trusted) return deny("LOCATION_UNTRUSTED", seen);
  if (!isJurisdictionCode(location.jurisdiction)) return deny("JURISDICTION_UNSUPPORTED", seen);

  const policy = policyInForce(input.policies, location.jurisdiction, input.product, now);
  const placed = {
    ...seen,
    jurisdiction: policy.jurisdiction,
    policyVersion: policy.policyVersion,
  };
  if (policy.status === "UNREVIEWED") return deny("JURISDICTION_UNREVIEWED", placed);
  if (policy.status === "RESTRICTED") return deny("JURISDICTION_RESTRICTED", placed);
  if (policy.status === "SUSPENDED") return deny("JURISDICTION_SUSPENDED", placed);

  if ((attestation.confirmedThreshold ?? 0) < policy.minAge) {
    return deny("AGE_THRESHOLD_NOT_MET", placed);
  }
  if (policy.ageAssurance !== "self_attestation") {
    const checked = { ...placed, verificationRef: input.verification.ref };
    if (input.verification.status !== "PASSED") return deny("VERIFICATION_INCOMPLETE", checked);
    return { ...deny("OK", checked), allowed: true };
  }
  return { ...deny("OK", placed), allowed: true };
}

/** The spec's three user-facing messages (section 7), by reason. */
export const MESSAGES = {
  age: "You do not meet the eligibility requirements for this service.",
  location:
    "We could not verify your location. Live trading is unavailable until verification succeeds.",
  jurisdiction:
    "Live trading is unavailable in your current jurisdiction. Research and simulated trading may be available.",
  attest: "Please confirm your age and accept the Terms of Service to continue.",
  verification: "Additional verification is required before live trading.",
} as const;

export function messageFor(reasonCode: ReasonCode): string | null {
  switch (reasonCode) {
    case "OK":
      return null;
    case "AGE_ATTESTATION_MISSING":
    case "AGE_ATTESTATION_DECLINED":
    case "AGE_ATTESTATION_OUTDATED":
      return MESSAGES.attest;
    case "AGE_ATTESTATION_INVALIDATED":
    case "AGE_UNDERAGE":
    case "AGE_THRESHOLD_NOT_MET":
      return MESSAGES.age;
    case "LOCATION_UNAVAILABLE":
    case "LOCATION_NOT_BOUND":
    case "LOCATION_EXPIRED":
    case "LOCATION_UNTRUSTED":
      return MESSAGES.location;
    case "JURISDICTION_UNSUPPORTED":
    case "JURISDICTION_UNREVIEWED":
    case "JURISDICTION_RESTRICTED":
    case "JURISDICTION_SUSPENDED":
      return MESSAGES.jurisdiction;
    case "VERIFICATION_INCOMPLETE":
      return MESSAGES.verification;
  }
}

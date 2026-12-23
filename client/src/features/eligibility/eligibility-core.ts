/**
 * Age gating spec, section 7 — pure logic for the onboarding eligibility
 * gate. A signed-in user confirms their age and accepts the Terms before
 * using the app; a browser that is only browsing is never asked. Pure: no
 * React, no `@/` imports.
 *
 * The gate is a courtesy to the user, not the control: the server records
 * and validates both confirmations, and decides eligibility itself.
 */

/** Mirrors `AGE_ATTESTATION_VERSION` in `server/src/lib/eligibility/attestation.ts`. */
export const AGE_ATTESTATION_VERSION = "2026-12-23";
/** Mirrors `PRIVACY_VERSION` in `server/src/lib/legal.ts`. */
export const PRIVACY_VERSION = "2026-10-02";

/** The spec's wording, verbatim. The age is filled from what the server requires. */
export const ageStatement = (age: number): string =>
  `I confirm that I am at least ${String(age)} years old`;
export const TERMS_STATEMENT =
  "I agree to the Terms of Service and acknowledge the Privacy Policy.";
export const AGE_FAILURE = "You do not meet the eligibility requirements for this service.";

export type AttestationState =
  | "valid"
  | "missing"
  | "declined"
  | "outdated"
  | "underage"
  | "invalidated";

export interface EligibilityWire {
  attestation: { state: AttestationState };
  required: {
    ageThreshold: number;
    attestationVersion: string;
    termsVersion: string;
    privacyVersion: string;
  };
}

export interface GateInput {
  authenticated: boolean;
  /** The eligibility read has completed (success or failure). */
  loaded: boolean;
  /** The read's answer; null while loading or when it failed. */
  eligibility: EligibilityWire | null;
}

export type GateState = "hidden" | "loading" | "required" | "blocked" | "unavailable" | "clear";

/**
 * hidden      logged out: nothing to confirm.
 * loading     signed in, standing unknown: hold the app.
 * required    signed in without a current confirmation: ask for both.
 * blocked     known ineligible: only a review changes this.
 * unavailable the read failed: standing unknown is not a pass, so offer a retry.
 * clear       a current confirmation is on record.
 */
export function eligibilityGate(input: GateInput): GateState {
  if (!input.authenticated) return "hidden";
  if (!input.loaded) return "loading";
  if (input.eligibility === null) return "unavailable";
  const state = input.eligibility.attestation.state;
  if (state === "valid") return "clear";
  return state === "underage" || state === "invalidated" ? "blocked" : "required";
}

/** Continue is offered only with both boxes ticked and nothing in flight. */
export function canContinue(input: { age: boolean; terms: boolean; saving: boolean }): boolean {
  return input.age && input.terms && !input.saving;
}

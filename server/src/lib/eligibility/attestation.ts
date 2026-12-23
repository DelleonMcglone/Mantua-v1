/**
 * Age self-attestation (age gating spec, section 2). Pure: no database, no
 * environment. A user's standing is read from their recorded events, oldest
 * first; nothing the browser sends is trusted on its own.
 *
 * Self-attestation is the user's declaration, not independent verification.
 * No date of birth, name or document is involved anywhere in this module.
 */

/** The lowest age anyone may confirm. A jurisdiction policy may ask for more. */
export const BASE_MIN_AGE = 18;

/** The wording version of the declaration. Changing the text the user
 *  confirms means a new version here and in the client mirror
 *  (`client/src/features/eligibility/eligibility-core.ts`), and every user
 *  is asked once more. */
export const AGE_ATTESTATION_VERSION = "2026-12-23";

export const ATTESTATION_KINDS = [
  "confirmed",
  "declined",
  "underage",
  "invalidated",
  "review_cleared",
] as const;
export type AttestationKind = (typeof ATTESTATION_KINDS)[number];

export interface AttestationEvent {
  kind: string;
  ageThreshold: number | null;
  attestationVersion: string | null;
  termsVersion: string | null;
  privacyVersion: string | null;
  createdAt: Date;
}

/**
 * valid       a current declaration at or above the required age
 * missing     never declared, or cleared by a review and not yet declared again
 * declined    the newest declaration was a refusal
 * outdated    declared, but the wording or the required age has changed since
 * underage    the user said they are under age: blocked until a review clears it
 * invalidated an authorized review withdrew the declaration: blocked likewise
 */
export type AttestationState =
  | "valid"
  | "missing"
  | "declined"
  | "outdated"
  | "underage"
  | "invalidated";

export interface AttestationStanding {
  state: AttestationState;
  /** The age the user is on record as having confirmed, when one stands. */
  confirmedThreshold: number | null;
  attestationVersion: string | null;
  termsVersion: string | null;
  privacyVersion: string | null;
  confirmedAt: Date | null;
}

const NONE = {
  confirmedThreshold: null,
  attestationVersion: null,
  termsVersion: null,
  privacyVersion: null,
  confirmedAt: null,
} as const;

/**
 * The user's standing against the current declaration and a required age.
 *
 * A block (underage, invalidated) is lifted only by a review. A user's own
 * later "confirmed" while blocked is ignored, so registering again or
 * resubmitting the form cannot undo known ineligibility. After a review
 * clears a block the user must declare again: the earlier declaration is
 * not restored.
 */
export function attestationStanding(
  events: readonly AttestationEvent[],
  requiredThreshold: number = BASE_MIN_AGE,
): AttestationStanding {
  const ordered = [...events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  let block: "underage" | "invalidated" | null = null;
  let confirmed: AttestationEvent | null = null;
  let declined = false;
  for (const event of ordered) {
    switch (event.kind) {
      case "underage":
        block = "underage";
        confirmed = null;
        break;
      case "invalidated":
        block = "invalidated";
        confirmed = null;
        break;
      case "review_cleared":
        block = null;
        confirmed = null;
        declined = false;
        break;
      case "confirmed":
        if (block === null && event.ageThreshold !== null) {
          confirmed = event;
          declined = false;
        }
        break;
      case "declined":
        declined = true;
        break;
      default:
        // An unknown kind is never read as a confirmation.
        break;
    }
  }
  if (block !== null) return { state: block, ...NONE };
  if (confirmed === null) return { state: declined ? "declined" : "missing", ...NONE };
  const record = {
    confirmedThreshold: confirmed.ageThreshold,
    attestationVersion: confirmed.attestationVersion,
    termsVersion: confirmed.termsVersion,
    privacyVersion: confirmed.privacyVersion,
    confirmedAt: confirmed.createdAt,
  };
  const current =
    confirmed.attestationVersion === AGE_ATTESTATION_VERSION &&
    (confirmed.ageThreshold ?? 0) >= Math.max(requiredThreshold, BASE_MIN_AGE);
  return { state: current ? "valid" : "outdated", ...record };
}

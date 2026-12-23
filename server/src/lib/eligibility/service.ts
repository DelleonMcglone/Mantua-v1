/**
 * The central eligibility service (age gating spec, section 6): the one
 * place that reads a user's recorded attestation, the jurisdiction policy,
 * the location evidence and any policy-required check, decides, and writes
 * the decision to the audit log.
 *
 * It takes its reads and writes as arguments, so the logic is tested
 * without a database and the database half lives in `store.ts`.
 *
 * Location evidence comes from the provider in `location.ts`. Until one is
 * chosen that is the deny-all default: there is never location evidence, so
 * live trading is never allowed by this service. `noSources` is the same
 * answer without a provider, for tests and for the extra-check source.
 */
import {
  attestationStanding,
  type AttestationEvent,
  type AttestationStanding,
} from "./attestation.ts";
import {
  decideEligibility,
  ELIGIBILITY_ACTIONS,
  type Decision,
  type EligibilityAction,
  type LocationEvidence,
  type VerificationStatus,
} from "./decide.ts";
import { DEFAULT_PRODUCT, type PolicyRecord, type Product } from "./jurisdictions.ts";

export interface DecisionRecord {
  userId: string;
  /** An eligibility action, or "registration" for an attestation attempt. */
  action: EligibilityAction | "registration";
  allowed: boolean;
  reasonCode: string;
  ageThreshold: number | null;
  attestationVersion: string | null;
  termsVersion: string | null;
  privacyVersion: string | null;
  jurisdiction: string | null;
  policyVersion: number | null;
  geolocationRef: string | null;
  verificationRef: string | null;
  correlationId: string;
}

export interface EligibilityReads {
  attestationEvents: (userId: string) => Promise<AttestationEvent[]>;
  policies: (product: Product) => Promise<PolicyRecord[]>;
}

export interface EligibilitySources {
  /** Fresh physical-location evidence for this user and session, or null. */
  location: (userId: string, sessionId: string | null) => Promise<LocationEvidence | null>;
  /** Where the user stands on a policy-required extra check. */
  verification: (userId: string) => Promise<{ status: VerificationStatus; ref: string | null }>;
}

/** No provider is integrated: no location evidence, no extra check started. */
export const noSources: EligibilitySources = {
  location: () => Promise.resolve(null),
  verification: () => Promise.resolve({ status: "NOT_STARTED", ref: null }),
};

export interface EvaluateRequest {
  userId: string;
  action: EligibilityAction;
  sessionId?: string | null;
  product?: Product;
  correlationId: string;
  now?: Date;
}

export interface Evaluation {
  decision: Decision;
  attestation: AttestationStanding;
}

export interface EligibilityDeps {
  reads: EligibilityReads;
  sources: EligibilitySources;
  record: (row: DecisionRecord) => Promise<void>;
}

async function gather(
  deps: Pick<EligibilityDeps, "reads" | "sources">,
  userId: string,
  sessionId: string | null,
  product: Product,
) {
  const [events, policies] = await Promise.all([
    deps.reads.attestationEvents(userId),
    deps.reads.policies(product),
  ]);
  // A provider that fails is a provider with no answer: deny, don't throw.
  const location = await deps.sources.location(userId, sessionId).catch(() => null);
  const verification = await deps.sources
    .verification(userId)
    .catch(() => ({ status: "REVIEW_REQUIRED" as const, ref: null }));
  return { attestation: attestationStanding(events), policies, location, verification };
}

/**
 * Decide one action for one user and record the decision. A caller that
 * gates anything on the answer must use this, not `eligibilityStatus`: if
 * the decision cannot be written to the audit log, this throws, and the
 * caller must treat that as a denial.
 */
export async function evaluateEligibility(
  deps: EligibilityDeps,
  request: EvaluateRequest,
): Promise<Evaluation> {
  const sessionId = request.sessionId ?? null;
  const product = request.product ?? DEFAULT_PRODUCT;
  const facts = await gather(deps, request.userId, sessionId, product);
  const decision = decideEligibility({
    action: request.action,
    userId: request.userId,
    sessionId,
    product,
    now: request.now ?? new Date(),
    ...facts,
  });
  await deps.record({
    userId: request.userId,
    action: request.action,
    allowed: decision.allowed,
    reasonCode: decision.reasonCode,
    ageThreshold: facts.attestation.confirmedThreshold,
    attestationVersion: facts.attestation.attestationVersion,
    termsVersion: facts.attestation.termsVersion,
    privacyVersion: facts.attestation.privacyVersion,
    jurisdiction: decision.jurisdiction,
    policyVersion: decision.policyVersion,
    geolocationRef: decision.geolocationRef,
    verificationRef: decision.verificationRef,
    correlationId: request.correlationId,
  });
  return { decision, attestation: facts.attestation };
}

export interface EligibilityStatus {
  attestation: AttestationStanding;
  access: Record<EligibilityAction, Decision>;
}

/**
 * The user's standing on every tier, for display only. Not recorded, and
 * never an authorization: the screens read it to explain and to disable
 * controls, while the server decides again with `evaluateEligibility`.
 */
export async function eligibilityStatus(
  deps: Pick<EligibilityDeps, "reads" | "sources">,
  userId: string,
  options: { sessionId?: string | null; product?: Product; now?: Date } = {},
): Promise<EligibilityStatus> {
  const sessionId = options.sessionId ?? null;
  const product = options.product ?? DEFAULT_PRODUCT;
  const now = options.now ?? new Date();
  const facts = await gather(deps, userId, sessionId, product);
  const access = Object.fromEntries(
    ELIGIBILITY_ACTIONS.map((action) => [
      action,
      decideEligibility({ action, userId, sessionId, product, now, ...facts }),
    ]),
  ) as Record<EligibilityAction, Decision>;
  return { attestation: facts.attestation, access };
}

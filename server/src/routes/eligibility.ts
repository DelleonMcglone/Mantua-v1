/**
 * Age gating spec, phases 1 and 3 — the signed-in user's eligibility.
 *
 * GET  /api/eligibility — where the user stands: the age attestation, what
 *      the current declaration asks them to confirm, and whether research,
 *      paper trading and live trading are open to them, each with a reason.
 *      For display. The server decides again wherever it matters.
 * POST /api/eligibility/age-attestation — record the user's declaration.
 *      Both confirmations must be true and name the current versions; the
 *      server records the declaration and the Terms and Privacy acceptances
 *      together. A refusal or an under-age disclosure is recorded too, and
 *      an under-age disclosure blocks the account until an authorized
 *      review clears it: submitting again does not.
 *
 * Nothing here asks for a date of birth, a name or a document.
 */
import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  AGE_ATTESTATION_VERSION,
  BASE_MIN_AGE,
  attestationStanding,
  type AttestationEvent,
} from "../lib/eligibility/attestation.ts";
import { MESSAGES, messageFor, type Decision } from "../lib/eligibility/decide.ts";
import {
  eligibilityStatus,
  type DecisionRecord,
  type EligibilityStatus,
} from "../lib/eligibility/service.ts";
import {
  eligibilityDeps,
  insertAttestationEvent,
  insertConfirmedAttestation,
  insertDecision,
  readAttestationEvents,
  type NewAttestationEvent,
} from "../lib/eligibility/store.ts";
import { PRIVACY_VERSION, TERMS_VERSION } from "../lib/legal.ts";
import { logger } from "../lib/logger.ts";
import { ensureUser } from "../lib/users.ts";
import { requireAuth } from "../middleware/auth.ts";
import { writeRateLimiter } from "../middleware/rate-limit.ts";

export interface EligibilityRouteDeps {
  ensureUser: (privyUserId: string) => Promise<string>;
  status: (userId: string) => Promise<EligibilityStatus>;
  events: (userId: string) => Promise<AttestationEvent[]>;
  recordEvent: (event: NewAttestationEvent) => Promise<void>;
  recordConfirmed: (event: {
    userId: string;
    ageThreshold: number;
    attestationVersion: string;
    termsVersion: string;
    privacyVersion: string;
  }) => Promise<void>;
  recordDecision: (row: DecisionRecord) => Promise<void>;
}

const attestSchema = z.object({
  /** "I confirm that I am at least 18 years old." */
  ageConfirmed: z.boolean(),
  /** "I agree to the Terms of Service and acknowledge the Privacy Policy." */
  termsAccepted: z.boolean(),
  /** The user said they are under the required age. */
  underage: z.boolean().optional(),
  /** The age the declaration on screen named. */
  ageThreshold: z.number().int().min(BASE_MIN_AGE).max(99),
  attestationVersion: z.string().min(1).max(16),
  termsVersion: z.string().min(1).max(16),
  privacyVersion: z.string().min(1).max(16),
});

/** What the current declaration asks a user to confirm. */
const REQUIRED = {
  ageThreshold: BASE_MIN_AGE,
  attestationVersion: AGE_ATTESTATION_VERSION,
  termsVersion: TERMS_VERSION,
  privacyVersion: PRIVACY_VERSION,
} as const;

function tier(decision: Decision) {
  return {
    allowed: decision.allowed,
    reasonCode: decision.reasonCode,
    message: messageFor(decision.reasonCode),
  };
}

export function createEligibilityRouter(overrides: Partial<EligibilityRouteDeps> = {}): Router {
  const deps: EligibilityRouteDeps = {
    ensureUser: overrides.ensureUser ?? ensureUser,
    status: overrides.status ?? ((userId) => eligibilityStatus(eligibilityDeps, userId)),
    events: overrides.events ?? readAttestationEvents,
    recordEvent: overrides.recordEvent ?? insertAttestationEvent,
    recordConfirmed: overrides.recordConfirmed ?? insertConfirmedAttestation,
    recordDecision: overrides.recordDecision ?? insertDecision,
  };
  const router = Router();

  router.get("/api/eligibility", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = await deps.ensureUser(req.privyUserId ?? "");
      const status = await deps.status(userId);
      res.setHeader("Cache-Control", "no-store");
      res.json({
        attestation: {
          state: status.attestation.state,
          confirmedThreshold: status.attestation.confirmedThreshold,
          confirmedAt: status.attestation.confirmedAt?.toISOString() ?? null,
        },
        required: REQUIRED,
        access: {
          research: tier(status.access.research),
          paperTrading: tier(status.access.paper_trading),
          liveTrading: tier(status.access.live_trading),
        },
      });
    } catch (err) {
      logger.error({ err }, "eligibility: status read failed");
      res.status(500).json({ error: "Eligibility status unavailable", code: "INTERNAL" });
    }
  });

  router.post(
    "/api/eligibility/age-attestation",
    requireAuth,
    writeRateLimiter,
    async (req: Request, res: Response) => {
      const parsed = attestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid attestation", code: "BAD_REQUEST" });
        return;
      }
      const body = parsed.data;
      const correlationId = randomUUID();
      const versions = {
        attestationVersion: body.attestationVersion,
        termsVersion: body.termsVersion,
        privacyVersion: body.privacyVersion,
      };
      try {
        const userId = await deps.ensureUser(req.privyUserId ?? "");
        const decide = (allowed: boolean, reasonCode: string, ageThreshold: number | null) =>
          deps.recordDecision({
            userId,
            action: "registration",
            allowed,
            reasonCode,
            ageThreshold,
            ...versions,
            jurisdiction: null,
            policyVersion: null,
            geolocationRef: null,
            verificationRef: null,
            correlationId,
          });
        const refuse = (reasonCode: string) => {
          res
            .status(403)
            .json({ error: MESSAGES.age, code: "AGE_INELIGIBLE", reasonCode, correlationId });
        };

        // A known block stands whatever this request says.
        const standing = attestationStanding(await deps.events(userId));
        if (standing.state === "underage" || standing.state === "invalidated") {
          const reasonCode =
            standing.state === "underage" ? "AGE_UNDERAGE" : "AGE_ATTESTATION_INVALIDATED";
          await decide(false, reasonCode, null);
          refuse(reasonCode);
          return;
        }
        if (body.underage === true) {
          await deps.recordEvent({ userId, kind: "underage", source: "user", ...versions });
          await decide(false, "AGE_UNDERAGE", null);
          refuse("AGE_UNDERAGE");
          return;
        }
        if (
          body.attestationVersion !== REQUIRED.attestationVersion ||
          body.termsVersion !== REQUIRED.termsVersion ||
          body.privacyVersion !== REQUIRED.privacyVersion
        ) {
          res.status(409).json({
            error: "This page is out of date. Reload to see the current terms.",
            code: "STALE_VERSION",
            required: REQUIRED,
          });
          return;
        }
        if (!body.ageConfirmed) {
          await deps.recordEvent({ userId, kind: "declined", source: "user", ...versions });
          await decide(false, "AGE_ATTESTATION_DECLINED", null);
          refuse("AGE_ATTESTATION_DECLINED");
          return;
        }
        if (!body.termsAccepted) {
          res.status(400).json({
            error: "Please accept the Terms of Service and acknowledge the Privacy Policy.",
            code: "TERMS_REQUIRED",
          });
          return;
        }
        await deps.recordConfirmed({ userId, ageThreshold: body.ageThreshold, ...versions });
        await decide(true, "OK", body.ageThreshold);
        res.status(201).json({ ok: true, state: "valid", required: REQUIRED, correlationId });
      } catch (err) {
        logger.error({ err, correlationId }, "eligibility: attestation write failed");
        res.status(500).json({ error: "Could not record your confirmation", code: "INTERNAL" });
      }
    },
  );

  return router;
}

export const eligibilityRouter = createEligibilityRouter();

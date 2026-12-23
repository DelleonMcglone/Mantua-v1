/**
 * Age gating spec, phase 2 — the operator's side, behind `MANTUA_OPS_KEY`.
 *
 * GET  /api/ops/eligibility/jurisdictions — every US jurisdiction with the
 *      policy in force. One with no recorded row reads UNREVIEWED.
 * POST /api/ops/eligibility/jurisdictions — record a policy change as the
 *      next policy version. Every change names its reviewer; ALLOWED also
 *      needs the legal basis, the evidence and the next review date. Rows
 *      are never edited: a correction is another change.
 * POST /api/ops/eligibility/attestation-review — an authorized review
 *      withdraws a user's age declaration, or clears a block so the user
 *      may declare again. It cannot declare for the user.
 *
 * The key proves the caller is the operator. It does not prove counsel
 * approved anything: that is what the reviewer, legal basis and evidence
 * fields are on record for.
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { JurisdictionPolicyRow } from "../db/schema/eligibility.ts";
import { logAudit } from "../lib/audit.ts";
import { BASE_MIN_AGE } from "../lib/eligibility/attestation.ts";
import {
  AGE_ASSURANCE_METHODS,
  DEFAULT_PRODUCT,
  JURISDICTION_CODES,
  POLICY_STATUSES,
  PRODUCTS,
  US_JURISDICTIONS,
  isJurisdictionCode,
  isProduct,
  policyInForce,
  type Product,
} from "../lib/eligibility/jurisdictions.ts";
import {
  insertAttestationEvent,
  insertPolicy,
  readPolicies,
  userIdByPrivyId,
  type NewAttestationEvent,
  type NewPolicy,
} from "../lib/eligibility/store.ts";
import { logger } from "../lib/logger.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";

export interface OpsEligibilityDeps {
  policies: (product: Product) => Promise<JurisdictionPolicyRow[]>;
  recordPolicy: (policy: NewPolicy) => Promise<JurisdictionPolicyRow>;
  userId: (privyUserId: string) => Promise<string | null>;
  recordEvent: (event: NewAttestationEvent) => Promise<void>;
  audit: (event: string, params: Record<string, unknown>) => Promise<void>;
  now: () => Date;
}

const text = (max: number) => z.string().trim().min(1).max(max);

export const policyChangeSchema = z
  .object({
    jurisdiction: z.string().refine(isJurisdictionCode, "Unknown jurisdiction"),
    product: z.enum(PRODUCTS).default(DEFAULT_PRODUCT),
    status: z.enum(POLICY_STATUSES),
    minAge: z.number().int().min(BASE_MIN_AGE).max(99).default(BASE_MIN_AGE),
    ageAssurance: z.enum(AGE_ASSURANCE_METHODS).default("self_attestation"),
    obligations: text(4000).optional(),
    effectiveFrom: z.coerce.date().optional(),
    effectiveTo: z.coerce.date().optional(),
    legalBasis: text(4000).optional(),
    evidence: text(4000).optional(),
    reviewer: text(128),
    nextReviewDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    note: text(4000).optional(),
  })
  .refine(
    (p) =>
      p.status !== "ALLOWED" ||
      (p.legalBasis !== undefined && p.evidence !== undefined && p.nextReviewDate !== undefined),
    { error: "ALLOWED needs the legal basis, the evidence and the next review date" },
  )
  .refine(
    (p) =>
      p.effectiveTo === undefined ||
      p.effectiveFrom === undefined ||
      p.effectiveTo.getTime() > p.effectiveFrom.getTime(),
    { error: "effectiveTo must be after effectiveFrom" },
  );

const reviewSchema = z.object({
  privyUserId: text(128),
  action: z.enum(["invalidate", "clear"]),
  reviewer: text(128),
  note: text(4000),
});

async function auditLog(event: string, params: Record<string, unknown>): Promise<void> {
  await logAudit({
    action: "eligibility_update",
    outcome: "success",
    params: { event, ...params },
  });
}

export function createOpsEligibilityRouter(overrides: Partial<OpsEligibilityDeps> = {}): Router {
  const deps: OpsEligibilityDeps = {
    policies: overrides.policies ?? readPolicies,
    recordPolicy: overrides.recordPolicy ?? insertPolicy,
    userId: overrides.userId ?? userIdByPrivyId,
    recordEvent: overrides.recordEvent ?? insertAttestationEvent,
    audit: overrides.audit ?? auditLog,
    now: overrides.now ?? (() => new Date()),
  };
  const router = Router();

  router.get(
    "/api/ops/eligibility/jurisdictions",
    requireOpsAuth,
    async (req: Request, res: Response) => {
      const asked = req.query["product"];
      const product = isProduct(asked) ? asked : DEFAULT_PRODUCT;
      try {
        const rows = await deps.policies(product);
        const now = deps.now();
        res.setHeader("Cache-Control", "no-store");
        res.json({
          product,
          asOf: now.toISOString(),
          jurisdictions: JURISDICTION_CODES.map((code) => {
            const inForce = policyInForce(rows, code, product, now);
            const row = rows.find((r) => r.policyVersion === inForce.policyVersion);
            return {
              jurisdiction: code,
              name: US_JURISDICTIONS[code],
              status: inForce.status,
              minAge: inForce.minAge,
              ageAssurance: inForce.ageAssurance,
              policyVersion: inForce.policyVersion,
              reviewer: row?.reviewer ?? null,
              legalBasis: row?.legalBasis ?? null,
              effectiveFrom: row?.effectiveFrom.toISOString() ?? null,
              effectiveTo: row?.effectiveTo?.toISOString() ?? null,
              nextReviewDate: row?.nextReviewDate ?? null,
            };
          }),
        });
      } catch (err) {
        logger.error({ err }, "ops eligibility: policy read failed");
        res.status(500).json({ error: "Policy unavailable", code: "INTERNAL" });
      }
    },
  );

  router.post(
    "/api/ops/eligibility/jurisdictions",
    requireOpsAuth,
    async (req: Request, res: Response) => {
      const parsed = policyChangeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues.at(0)?.message ?? "Invalid policy change",
          code: "BAD_REQUEST",
        });
        return;
      }
      const change = parsed.data;
      try {
        const row = await deps.recordPolicy({
          jurisdiction: change.jurisdiction,
          product: change.product,
          status: change.status,
          minAge: change.minAge,
          ageAssurance: change.ageAssurance,
          obligations: change.obligations ?? null,
          effectiveFrom: change.effectiveFrom ?? deps.now(),
          effectiveTo: change.effectiveTo ?? null,
          legalBasis: change.legalBasis ?? null,
          evidence: change.evidence ?? null,
          reviewer: change.reviewer,
          nextReviewDate: change.nextReviewDate ?? null,
          note: change.note ?? null,
        });
        await deps.audit("jurisdiction_policy", {
          policyVersion: row.policyVersion,
          jurisdiction: row.jurisdiction,
          product: row.product,
          status: row.status,
          reviewer: row.reviewer,
        });
        res.status(201).json({ policy: row });
      } catch (err) {
        logger.error({ err }, "ops eligibility: policy write failed");
        res.status(500).json({
          error: "The policy change was not recorded. Read the list and try again.",
          code: "INTERNAL",
        });
      }
    },
  );

  router.post(
    "/api/ops/eligibility/attestation-review",
    requireOpsAuth,
    async (req: Request, res: Response) => {
      const parsed = reviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid review", code: "BAD_REQUEST" });
        return;
      }
      const review = parsed.data;
      try {
        const userId = await deps.userId(review.privyUserId);
        if (userId === null) {
          res.status(404).json({ error: "No such user", code: "NOT_FOUND" });
          return;
        }
        const kind = review.action === "invalidate" ? "invalidated" : "review_cleared";
        await deps.recordEvent({
          userId,
          kind,
          source: "review",
          reviewer: review.reviewer,
          note: review.note,
        });
        await deps.audit("attestation_review", { userId, kind, reviewer: review.reviewer });
        res.status(201).json({ ok: true, kind });
      } catch (err) {
        logger.error({ err }, "ops eligibility: review write failed");
        res.status(500).json({ error: "The review was not recorded", code: "INTERNAL" });
      }
    },
  );

  return router;
}

export const opsEligibilityRouter = createOpsEligibilityRouter();

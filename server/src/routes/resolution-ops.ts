/**
 * Task 044 (D-104 / P-010) — the internal resolution ops surface.
 *
 * Three things, all operator-only. The read (`GET`) sits behind the same
 * internal-auth posture as the crons (`requireCronSecret`). The three
 * settlement-changing `POST`s sit behind their own key (Track A1,
 * `requireResolutionOpsKey` — Bearer RESOLUTION_OPS_KEY, 503 when unset or
 * equal to CRON_SECRET), because third-party schedulers hold CRON_SECRET:
 *
 *  - `GET  /api/ops/resolution` — the P-010 verifiability surface: every
 *    settlement row (txHash, signer, method, confidence state, source
 *    payload summary, dispute-window timestamps, Arcscan link) plus the
 *    pending review queue with window/hold state. This is internal ops
 *    only — the public user UI stays chainless by design.
 *  - `POST /api/ops/resolution/hold` / `release` — park / un-park a pending
 *    outcome against its dispute window. Mandatory note, audit row; while
 *    held, an elapsed window never submits (executeResolution checks it).
 *  - `POST /api/ops/resolution/override` — the audited manual override:
 *    method `manual`, mandatory note, executed through the SAME submitter
 *    machinery as the automated sweep (`liveResolutionSubmitter` — the
 *    address-routed Resolver signer), recorded in the same `resolutions`
 *    table with the tx hash. Refuses when the market is not in a resolvable
 *    state. Raw-EOA overrides outside this path are recovery-only and get
 *    reconciled into the same tables after the fact (D-104).
 *
 * Dependency-injected via `createResolutionOpsRouter` so route tests fake
 * the store and submitter at these seams; the exported `resolutionOpsRouter`
 * wires the real drizzle store and on-chain submitter.
 */

import { checkEvidenceHash } from "../lib/sports/evidence-hash.ts";
import { Router, type Request, type Response } from "express";
import { privateKeyToAccount } from "viem/accounts";
import { z } from "zod";
import { db } from "../db/client.ts";
import { env } from "../env.ts";
import { logAudit } from "../lib/audit.ts";
import {
  drizzleLeaseStore,
  RESOLUTION_LEASE,
  withJobLease,
  type LeaseStore,
} from "../lib/job-lease.ts";
import { ARCSCAN_WEB } from "../lib/arcscan.ts";
import { ARC_CHAIN_ID, isSupportedChainId, type SupportedChainId } from "../lib/chains.ts";
import { logger } from "../lib/logger.ts";
import {
  keeperWallet,
  liveResolutionSubmitter,
  marketSignerWallet,
} from "../lib/sports/markets-onchain.ts";
import {
  checkOwnerApproval,
  configProblem,
  drizzleOverrideAuthStore,
  proposeOverride,
  type OverrideAuthConfig,
  type OverrideAuthStore,
} from "../lib/sports/override-authorization.ts";
import {
  authorizeManualOverride,
  type ManualOverrideEvidence,
} from "../lib/sports/resolution-criteria.ts";
import {
  drizzleResolutionLog,
  drizzleResolutionOpsStore,
  type ResolutionOpsStore,
} from "../lib/sports/resolution-store.ts";
import type { ResolutionLogWriter, ResolutionSubmitter } from "../lib/sports/resolution.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";
import { requireResolutionOpsKey } from "../middleware/resolution-ops-auth.ts";

export interface ResolutionOpsDeps {
  store: ResolutionOpsStore;
  submitterFor: (chainId: SupportedChainId) => ResolutionSubmitter | null;
  logFor: (chainId: SupportedChainId) => ResolutionLogWriter;
  now: () => Date;
  /** Track A2 — the lease shared with the settlement sweep. */
  leaseStore: () => LeaseStore;
  /** Review F-11 — owner approvals for overrides. */
  authStore: OverrideAuthStore;
  overrideAuth: (chainId: SupportedChainId) => OverrideAuthConfig;
}

/** Review F-11 — the live config: the owner's address from the env, and
 *  every address this server can sign with, which the owner's must not be. */
function liveOverrideAuth(chainId: SupportedChainId): OverrideAuthConfig {
  const signers = [
    liveResolutionSubmitter(chainId)?.signerAddress(),
    env.RESOLUTION_SIGNER_ADDRESS,
    env.SEEDER_ADDRESS,
    keeperWallet(chainId)?.account.address,
    marketSignerWallet(chainId)?.account.address,
    // Review N3: the admin key the server also holds.
    env.MANTUA_ADMIN_PRIVATE_KEY
      ? privateKeyToAccount(env.MANTUA_ADMIN_PRIVATE_KEY as `0x${string}`).address
      : undefined,
  ].filter((a): a is string => typeof a === "string" && a.length > 0);
  return {
    ownerAddress: env.OVERRIDE_OWNER_ADDRESS ?? null,
    serverSigners: signers,
    reviewDelayMs: env.OVERRIDE_REVIEW_DELAY_MINUTES * 60_000,
    ttlMs: env.OVERRIDE_AUTH_TTL_HOURS * 3_600_000,
  };
}

const chainIdSchema = z.number().int().refine(isSupportedChainId, "Unsupported chainId").optional();

const holdSchema = z.object({
  providerEventId: z.string().min(1).max(128),
  /** Mandatory operator justification (D-104). */
  note: z.string().trim().min(1).max(2000),
  chainId: chainIdSchema,
});

const overrideFields = {
  marketId: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
  action: z.enum(["resolve", "void"]),
  /** Market vocabulary: 0 = this market's YES won, 1 = its NO won. */
  outcome: z.union([z.literal(0), z.literal(1)]).optional(),
  chainId: chainIdSchema,
};
const needsOutcome = {
  error: 'outcome (0|1) is required for action "resolve"',
  path: ["outcome"],
};

/** Review F-11 — step 1: the ops key proposes; the owner signs the result. */
const proposeSchema = z
  .object({
    ...overrideFields,
    /** Mandatory operator justification (D-104). */
    note: z.string().trim().min(1).max(2000),
    /** What was checked (links, quotes, the official result). Bound into
     *  the owner's signature by its hash. */
    evidence: z.string().trim().min(1).max(4000),
  })
  .refine((v) => v.action !== "resolve" || v.outcome !== undefined, needsOutcome);

/** Step 3: the ops key executes with the owner's signature. */
const overrideSchema = z
  .object({
    ...overrideFields,
    authorizationId: z.uuid(),
    ownerSignature: z.string().regex(/^0x[a-fA-F0-9]{130}$/),
    /** Ignored: the approved note is the one recorded. */
    note: z.string().max(2000).optional(),
  })
  .refine((v) => v.action !== "resolve" || v.outcome !== undefined, needsOutcome);

const cancelSchema = z.object({
  authorizationId: z.uuid(),
  note: z.string().trim().min(1).max(2000),
});

/** Market states an operator override may act on. RESOLVED/SETTLED/INVALID
 *  markets are already settled — overriding them would double-resolve. */
const RESOLVABLE_STATES = new Set(["OPEN", "FROZEN"]);

/** Compact, human-scannable digest of a `source_payload` bundle. */
export function summarizeSourcePayload(payload: unknown): Record<string, unknown> | null {
  if (payload === null || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  if (p["schema"] !== "resolution-evidence@1") {
    return { keys: Object.keys(p).slice(0, 12) };
  }
  const criteria = Array.isArray(p["criteria"]) ? (p["criteria"] as { pass?: boolean }[]) : null;
  const consensus = p["consensus"] as Record<string, unknown> | undefined;
  return {
    schema: p["schema"],
    ...(typeof p["kind"] === "string" ? { kind: p["kind"] } : {}),
    providerEventId: p["providerEventId"] ?? null,
    ...(typeof p["policy"] === "string" ? { policy: p["policy"] } : {}),
    ...(consensus && typeof consensus["kind"] === "string" ? { consensus: consensus["kind"] } : {}),
    ...(criteria
      ? {
          criteriaPassed: criteria.filter((c) => c.pass === true).length,
          criteriaTotal: criteria.length,
        }
      : {}),
    ...(typeof p["note"] === "string" ? { note: p["note"] } : {}),
    decidedAt: p["decidedAt"] ?? null,
  };
}

export function createResolutionOpsRouter(overrides: Partial<ResolutionOpsDeps> = {}): Router {
  const deps: ResolutionOpsDeps = {
    store: overrides.store ?? drizzleResolutionOpsStore(db),
    submitterFor: overrides.submitterFor ?? liveResolutionSubmitter,
    logFor: overrides.logFor ?? ((chainId) => drizzleResolutionLog(db, chainId)),
    now: overrides.now ?? (() => new Date()),
    leaseStore: overrides.leaseStore ?? (() => drizzleLeaseStore(db)),
    authStore: overrides.authStore ?? drizzleOverrideAuthStore(db),
    overrideAuth: overrides.overrideAuth ?? liveOverrideAuth,
  };
  const router = Router();

  // ── P-010 — list/inspect resolutions + the pending queue ───────────────
  router.get("/api/ops/resolution", requireCronSecret, async (req: Request, res: Response) => {
    const rawLimit = Number(req.query["limit"] ?? 50);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 && rawLimit <= 200 ? rawLimit : 50;
    const chainId = ARC_CHAIN_ID;
    try {
      const [rows, pending] = await Promise.all([
        deps.store.listResolutions(limit),
        deps.store.listPending(chainId, limit),
      ]);
      res.json({
        disputeWindowSeconds: env.RESOLUTION_DISPUTE_WINDOW_SECONDS,
        resolutions: rows.map((r) => ({
          id: r.id,
          marketId: r.marketId,
          method: r.method,
          winningOutcomeIndex: r.winningOutcomeIndex,
          source: r.source,
          signer: r.signer,
          txHash: r.txHash,
          explorerUrl: r.txHash ? `${ARCSCAN_WEB}/tx/${r.txHash}` : null,
          confidenceState: r.confidenceState,
          note: r.note,
          disputeWindow:
            r.disputeWindowOpensAt && r.disputeWindowClosesAt
              ? { opensAt: r.disputeWindowOpensAt, closesAt: r.disputeWindowClosesAt }
              : null,
          sourcePayloadSummary: summarizeSourcePayload(r.sourcePayload),
          // Track D3: does the stored bundle still match the hash written with it?
          evidence: checkEvidenceHash({
            sourcePayload: r.sourcePayload,
            evidenceHash: r.evidenceHash ?? null,
          }),
          createdAt: r.createdAt,
        })),
        pending: pending.map((p) => ({
          providerEventId: p.providerEventId,
          chainId: p.chainId,
          state: p.state,
          policy: p.policy,
          reason: p.reason,
          winningOutcomeIndex: p.winningOutcomeIndex,
          disputeWindow:
            p.disputeWindowOpensAt && p.disputeWindowClosesAt
              ? { opensAt: p.disputeWindowOpensAt, closesAt: p.disputeWindowClosesAt }
              : null,
          operatorHold: p.operatorHoldAt
            ? { at: p.operatorHoldAt, note: p.operatorHoldNote }
            : null,
          firstFinalSeenAt: p.firstFinalSeenAt,
          updatedAt: p.updatedAt,
        })),
      });
    } catch (err) {
      logger.error({ err }, "resolution-ops: list failed");
      res.status(500).json({ error: "Failed to list resolutions", code: "INTERNAL" });
    }
  });

  // ── D-104 — operator hold / release ────────────────────────────────────
  router.post(
    "/api/ops/resolution/hold",
    requireResolutionOpsKey,
    async (req: Request, res: Response) => {
      const parsed = holdSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: "Invalid request", code: "BAD_REQUEST", details: parsed.error.issues });
        return;
      }
      const { providerEventId, note } = parsed.data;
      const chainId = parsed.data.chainId ?? ARC_CHAIN_ID;
      const at = deps.now();
      const result = await deps.store.setHold(providerEventId, chainId, note, at);
      if (result === "not_found") {
        res.status(404).json({
          error: "No resolution review exists for that event — nothing to hold",
          code: "REVIEW_NOT_FOUND",
        });
        return;
      }
      await logAudit({
        action: "market_resolution",
        outcome: "success",
        reason: `operator hold set: ${note}`,
        params: { providerEventId, op: "hold" },
        chainId,
      });
      res.json({ ok: true, providerEventId, chainId, heldAt: at.toISOString() });
    },
  );

  router.post(
    "/api/ops/resolution/release",
    requireResolutionOpsKey,
    async (req: Request, res: Response) => {
      const parsed = holdSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: "Invalid request", code: "BAD_REQUEST", details: parsed.error.issues });
        return;
      }
      const { providerEventId, note } = parsed.data;
      const chainId = parsed.data.chainId ?? ARC_CHAIN_ID;
      const result = await deps.store.clearHold(providerEventId, chainId, deps.now());
      if (result === "not_found") {
        res.status(404).json({
          error: "No resolution review exists for that event",
          code: "REVIEW_NOT_FOUND",
        });
        return;
      }
      if (result === "no_hold") {
        res.status(409).json({ error: "That event carries no operator hold", code: "NO_HOLD" });
        return;
      }
      await logAudit({
        action: "market_resolution",
        outcome: "success",
        reason: `operator hold released: ${note}`,
        params: { providerEventId, op: "release" },
        chainId,
      });
      res.json({ ok: true, providerEventId, chainId });
    },
  );

  // ── Review F-11 — owner approval, step 1: propose ─────────────────────
  router.post(
    "/api/ops/resolution/override/propose",
    requireResolutionOpsKey,
    async (req: Request, res: Response) => {
      const parsed = proposeSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: "Invalid request", code: "BAD_REQUEST", details: parsed.error.issues });
        return;
      }
      const { action, note, evidence } = parsed.data;
      const chainId = parsed.data.chainId ?? ARC_CHAIN_ID;
      const cfg = deps.overrideAuth(chainId);
      const problem = configProblem(cfg);
      if (problem) {
        res.status(503).json({ error: problem, code: "OWNER_AUTH_NOT_CONFIGURED" });
        return;
      }
      const ctx = await deps.store.marketContext(parsed.data.marketId);
      if (!ctx) {
        res.status(404).json({ error: "Unknown market", code: "MARKET_NOT_FOUND" });
        return;
      }
      if (!RESOLVABLE_STATES.has(ctx.state)) {
        res.status(409).json({
          error: `Market is ${ctx.state} — not in a resolvable state`,
          code: "MARKET_NOT_RESOLVABLE",
          state: ctx.state,
        });
        return;
      }
      const proposal = proposeOverride(
        {
          chainId,
          marketId: parsed.data.marketId,
          action,
          outcome: action === "resolve" ? (parsed.data.outcome ?? null) : null,
        },
        evidence,
        note,
        deps.now(),
        cfg,
      );
      const id = await deps.authStore.create(proposal);
      await logAudit({
        action: "market_resolution",
        outcome: "success",
        reason: `override proposed (${action}): ${note}`,
        params: {
          marketId: proposal.marketId,
          op: "override-propose",
          kind: action,
          outcome: proposal.outcome,
          authorizationId: id,
          evidenceHash: proposal.evidenceHash,
          notBefore: proposal.notBefore.toISOString(),
          expiresAt: proposal.expiresAt.toISOString(),
        },
        chainId,
      });
      res.json({
        ok: true,
        authorizationId: id,
        message: proposal.message,
        // Review N5: what the owner is approving, in words, beside the hash.
        evidence: proposal.evidence,
        note: proposal.note,
        providerEventId: ctx.providerEventId,
        notBefore: proposal.notBefore.toISOString(),
        expiresAt: proposal.expiresAt.toISOString(),
        sign: "npm run override:sign -w @mantua/server (owner, offline key)",
      });
    },
  );

  router.post(
    "/api/ops/resolution/override/cancel",
    requireResolutionOpsKey,
    async (req: Request, res: Response) => {
      const parsed = cancelSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: "Invalid request", code: "BAD_REQUEST", details: parsed.error.issues });
        return;
      }
      const ok = await deps.authStore.cancel(parsed.data.authorizationId, deps.now());
      await logAudit({
        action: "market_resolution",
        outcome: ok ? "success" : "failure",
        reason: `override authorization cancel: ${parsed.data.note}`,
        params: { op: "override-cancel", authorizationId: parsed.data.authorizationId },
      });
      if (!ok) {
        res.status(409).json({ error: "Not open (unknown, used or cancelled)", code: "NOT_OPEN" });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ── D-104 — audited manual override ────────────────────────────────────
  router.post(
    "/api/ops/resolution/override",
    requireResolutionOpsKey,
    // Track A2 — never submit while a sweep is submitting.
    withJobLease({ ...RESOLUTION_LEASE, store: () => deps.leaseStore() }),
    async (req: Request, res: Response) => {
      const parsed = overrideSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: "Invalid request", code: "BAD_REQUEST", details: parsed.error.issues });
        return;
      }
      const { action } = parsed.data;
      const marketId = parsed.data.marketId as `0x${string}`;
      const chainId = parsed.data.chainId ?? ARC_CHAIN_ID;
      // Review F-11: the ops key alone settles nothing.
      const authCfg = deps.overrideAuth(chainId);
      const problem = configProblem(authCfg);
      if (problem) {
        res.status(503).json({ error: problem, code: "OWNER_AUTH_NOT_CONFIGURED" });
        return;
      }

      const submitter = deps.submitterFor(chainId);
      if (!submitter) {
        res.status(503).json({
          error: "Resolution submission disabled — no authorised signer key for this chain",
          code: "RESOLUTION_DISABLED",
        });
        return;
      }

      const ctx = await deps.store.marketContext(marketId);
      if (!ctx) {
        res.status(404).json({ error: "Unknown market", code: "MARKET_NOT_FOUND" });
        return;
      }
      if (!RESOLVABLE_STATES.has(ctx.state)) {
        res.status(409).json({
          error: `Market is ${ctx.state} — not in a resolvable state`,
          code: "MARKET_NOT_RESOLVABLE",
          state: ctx.state,
        });
        return;
      }

      const at = deps.now();
      const auth = await deps.authStore.get(parsed.data.authorizationId);
      const approval = await checkOwnerApproval({
        auth,
        request: {
          chainId,
          marketId,
          action,
          outcome: action === "resolve" ? (parsed.data.outcome ?? null) : null,
        },
        signature: parsed.data.ownerSignature as `0x${string}`,
        ownerAddress: authCfg.ownerAddress as `0x${string}`,
        now: at,
      });
      if (!approval.ok || !auth) {
        const refusal = approval.ok
          ? { status: 404, code: "AUTHORIZATION_NOT_FOUND", error: "no such authorization" }
          : approval;
        await logAudit({
          action: "market_resolution",
          outcome: "failure",
          reason: `override refused (${refusal.code}): ${refusal.error}`,
          params: {
            marketId,
            op: "override",
            kind: action,
            authorizationId: parsed.data.authorizationId,
          },
          chainId,
        });
        res.status(refusal.status).json({ error: refusal.error, code: refusal.code });
        return;
      }
      // One use: claimed atomically before anything is sent, so a replay (or
      // two concurrent calls) cannot settle twice.
      if (!(await deps.authStore.consume(auth.id, at))) {
        res.status(409).json({ error: "authorization already used", code: "AUTHORIZATION_USED" });
        return;
      }
      const note = auth.note;
      const approvedBy = {
        authorizationId: auth.id,
        evidenceHash: auth.evidenceHash,
        nonce: auth.nonce,
        ownerAddress: authCfg.ownerAddress,
        ownerSignature: parsed.data.ownerSignature,
      };
      try {
        // Same in-line freeze sweep as the automated executor: the Resolver
        // requires FROZEN before resolve/void, and freeze is idempotent.
        await submitter.freeze(marketId).catch(() => null);

        let txHash: string;
        let evidence: ManualOverrideEvidence & { approvedBy: typeof approvedBy };
        if (action === "resolve") {
          const outcome = parsed.data.outcome as 0 | 1;
          // The ONLY authorization mint outside the criteria gate — the
          // deliberate, note-carrying D-104 operator path.
          const minted = authorizeManualOverride({
            marketId,
            outcome,
            providerEventId: ctx.providerEventId,
            note,
            nowSeconds: Math.floor(at.getTime() / 1000),
          });
          txHash = await submitter.resolve(minted);
          evidence = { ...minted.evidence, approvedBy };
        } else {
          txHash = await submitter.void(marketId);
          evidence = {
            schema: "resolution-evidence@1",
            kind: "manual-override",
            providerEventId: ctx.providerEventId,
            marketId,
            outcome: null,
            note,
            decidedAt: at.toISOString(),
            approvedBy,
          };
        }

        await deps.logFor(chainId).record({
          marketId,
          providerEventId: ctx.providerEventId ?? "",
          method: "manual",
          kind: action,
          outcome: action === "resolve" ? (parsed.data.outcome as number) : null,
          source: "operator",
          signer: submitter.signerAddress(),
          txHash,
          evidence,
          confidenceState: null,
          note,
        });
        // A manual RESOLVE settles the game's review too (the human act the
        // absorbing DISPUTED/MANUAL_REVIEW states wait for). A manual void
        // stays confidence-exempt, matching the automated pipeline (B4-005).
        if (action === "resolve" && ctx.providerEventId) {
          await deps.store.markManuallyResolved(ctx.providerEventId, chainId, txHash, note, at);
        }
        await logAudit({
          action: "market_resolution",
          outcome: "success",
          reason: `manual override (${action}): ${note}`,
          params: {
            marketId,
            op: "override",
            kind: action,
            outcome: action === "resolve" ? parsed.data.outcome : null,
            providerEventId: ctx.providerEventId,
            authorizationId: auth.id,
            evidenceHash: auth.evidenceHash,
          },
          txHash,
          chainId,
        });
        res.json({
          ok: true,
          marketId,
          kind: action,
          txHash,
          explorerUrl: `${ARCSCAN_WEB}/tx/${txHash}`,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error({ err, marketId, action }, "resolution-ops: manual override failed");
        await logAudit({
          action: "market_resolution",
          outcome: "failure",
          reason: `manual override (${action}) failed: ${message}`,
          params: { marketId, op: "override", kind: action },
          chainId,
        });
        res.status(502).json({ error: message, code: "SUBMIT_FAILED" });
      }
    },
  );

  return router;
}

export const resolutionOpsRouter = createResolutionOpsRouter();

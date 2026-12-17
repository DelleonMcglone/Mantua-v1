/**
 * Review F-11 — owner approval for settlement overrides.
 *
 * The ops key (RESOLUTION_OPS_KEY) alone used to be enough to settle any
 * market by hand. It is held by the server's environment and the owner's
 * Keychain, so one leak (or one compromised automation) could settle any
 * market. Now an override takes two independent factors:
 *
 *  1. The ops key **proposes** an override. The server records it bound to
 *     the chain, market, action, outcome, the hash of the evidence the
 *     owner checked, a random nonce, and a validity window that opens only
 *     after a review delay.
 *  2. The **owner signs** the exact proposal text with an Ethereum key the
 *     server never holds: an offline keystore unlocked by the owner's typed
 *     password (`npm run override:sign`). The server knows only the public
 *     address (OVERRIDE_OWNER_ADDRESS), and refuses an address that is one
 *     of its own signing keys.
 *  3. The ops key **executes** with the signature, inside the window. The
 *     authorization is used once (atomically), so a signature cannot be
 *     replayed, and it settles only what was signed.
 *
 * Every step writes an audit row. Without OVERRIDE_OWNER_ADDRESS the
 * override path is closed (fails closed), and hold/release are unchanged.
 */
import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { isAddress, keccak256, toBytes, verifyMessage } from "viem";
import type { DB } from "../../db/client.ts";
import { overrideAuthorizations } from "../../db/schema/override-authorizations.ts";

export const OVERRIDE_MESSAGE_VERSION = "mantua-settlement-override/1";
/** The shortest review delay the config accepts. */
export const MIN_REVIEW_DELAY_MS = 10 * 60_000;
export const DEFAULT_REVIEW_DELAY_MS = 30 * 60_000;
export const DEFAULT_AUTH_TTL_MS = 24 * 3_600_000;

export type OverrideAction = "resolve" | "void";

export interface OverrideRequest {
  chainId: number;
  marketId: string;
  action: OverrideAction;
  /** 0 | 1 for a resolve; null for a void. */
  outcome: number | null;
}

export interface OverrideAuthorization extends OverrideRequest {
  id: string;
  evidence: string;
  evidenceHash: `0x${string}`;
  note: string;
  nonce: `0x${string}`;
  message: string;
  proposedAt: Date;
  notBefore: Date;
  expiresAt: Date;
  usedAt: Date | null;
  cancelledAt: Date | null;
}

export function evidenceHash(evidence: string): `0x${string}` {
  return keccak256(toBytes(evidence));
}

/** The exact text the owner signs: every bound field, one per line. */
export function overrideMessage(
  a: Omit<
    OverrideAuthorization,
    "id" | "message" | "evidence" | "note" | "usedAt" | "cancelledAt" | "proposedAt"
  >,
): string {
  return [
    OVERRIDE_MESSAGE_VERSION,
    `chain: ${String(a.chainId)}`,
    `market: ${a.marketId.toLowerCase()}`,
    `action: ${a.action}`,
    `outcome: ${a.outcome === null ? "none" : String(a.outcome)}`,
    `evidence: ${a.evidenceHash}`,
    `nonce: ${a.nonce}`,
    `valid from: ${a.notBefore.toISOString()}`,
    `valid until: ${a.expiresAt.toISOString()}`,
  ].join("\n");
}

export interface OverrideAuthConfig {
  /** The owner's public address; null closes the override path. */
  ownerAddress: string | null;
  /** Addresses the server itself can sign with (resolver, seeder, keeper,
   *  market signer). The owner address must be none of them. */
  serverSigners: readonly string[];
  reviewDelayMs: number;
  ttlMs: number;
}

/** Why the override path is closed, or null when it is open. */
export function configProblem(cfg: OverrideAuthConfig): string | null {
  if (!cfg.ownerAddress) return "OVERRIDE_OWNER_ADDRESS is not set: overrides are closed";
  if (!isAddress(cfg.ownerAddress)) return "OVERRIDE_OWNER_ADDRESS is not an address";
  const owner = cfg.ownerAddress.toLowerCase();
  if (cfg.serverSigners.some((s) => s.toLowerCase() === owner)) {
    return "OVERRIDE_OWNER_ADDRESS is one of the server's own signing keys: it must be an offline key";
  }
  if (cfg.reviewDelayMs < MIN_REVIEW_DELAY_MS) return "the review delay is below the minimum";
  return null;
}

/** A new proposal, not yet stored. */
export function proposeOverride(
  req: OverrideRequest,
  evidence: string,
  note: string,
  now: Date,
  cfg: Pick<OverrideAuthConfig, "reviewDelayMs" | "ttlMs">,
  nonce: `0x${string}` = `0x${randomBytes(32).toString("hex")}`,
): Omit<OverrideAuthorization, "id"> {
  const notBefore = new Date(now.getTime() + cfg.reviewDelayMs);
  const expiresAt = new Date(notBefore.getTime() + cfg.ttlMs);
  const bound = {
    chainId: req.chainId,
    marketId: req.marketId.toLowerCase(),
    action: req.action,
    outcome: req.action === "void" ? null : req.outcome,
    evidenceHash: evidenceHash(evidence),
    nonce,
    notBefore,
    expiresAt,
  };
  return {
    ...bound,
    evidence,
    note,
    message: overrideMessage(bound),
    proposedAt: now,
    usedAt: null,
    cancelledAt: null,
  };
}

export type ApprovalCheck =
  | { ok: true }
  | { ok: false; status: number; code: string; error: string };

/** Everything but the one-time use, which the store does atomically. */
export async function checkOwnerApproval(input: {
  auth: OverrideAuthorization | null;
  request: OverrideRequest;
  signature: `0x${string}`;
  ownerAddress: `0x${string}`;
  now: Date;
}): Promise<ApprovalCheck> {
  const { auth, request, now } = input;
  const refuse = (status: number, code: string, error: string): ApprovalCheck => ({
    ok: false,
    status,
    code,
    error,
  });
  if (!auth) return refuse(404, "AUTHORIZATION_NOT_FOUND", "no such override authorization");
  if (auth.cancelledAt)
    return refuse(409, "AUTHORIZATION_CANCELLED", "this authorization was cancelled");
  if (auth.usedAt) return refuse(409, "AUTHORIZATION_USED", "this authorization was already used");
  if (now < auth.notBefore) {
    return refuse(
      425,
      "REVIEW_DELAY",
      `the review delay runs until ${auth.notBefore.toISOString()}`,
    );
  }
  if (now > auth.expiresAt)
    return refuse(410, "AUTHORIZATION_EXPIRED", "this authorization expired");
  const outcome = request.action === "void" ? null : request.outcome;
  if (
    auth.chainId !== request.chainId ||
    auth.marketId !== request.marketId.toLowerCase() ||
    auth.action !== request.action ||
    auth.outcome !== outcome
  ) {
    return refuse(403, "AUTHORIZATION_MISMATCH", "the request is not what the owner approved");
  }
  // The stored text must still be what the bound fields say (no edited row).
  if (auth.message !== overrideMessage(auth) || auth.evidenceHash !== evidenceHash(auth.evidence)) {
    return refuse(
      403,
      "AUTHORIZATION_TAMPERED",
      "the stored authorization does not match its fields",
    );
  }
  const valid = await verifyMessage({
    address: input.ownerAddress,
    message: auth.message,
    signature: input.signature,
  }).catch(() => false);
  if (!valid) return refuse(403, "OWNER_SIGNATURE_INVALID", "the owner signature does not verify");
  return { ok: true };
}

export interface OverrideAuthStore {
  create(a: Omit<OverrideAuthorization, "id">): Promise<string>;
  get(id: string): Promise<OverrideAuthorization | null>;
  /** Mark used if still unused and not cancelled; false otherwise. */
  consume(id: string, now: Date): Promise<boolean>;
  cancel(id: string, now: Date): Promise<boolean>;
}

type Row = typeof overrideAuthorizations.$inferSelect;
function fromRow(r: Row): OverrideAuthorization {
  return {
    id: r.id,
    chainId: r.chainId,
    marketId: r.marketId,
    action: r.action as OverrideAction,
    outcome: r.outcome,
    evidence: r.evidence,
    evidenceHash: r.evidenceHash as `0x${string}`,
    note: r.note,
    nonce: r.nonce as `0x${string}`,
    message: r.message,
    proposedAt: r.proposedAt,
    notBefore: r.notBefore,
    expiresAt: r.expiresAt,
    usedAt: r.usedAt,
    cancelledAt: r.cancelledAt,
  };
}

export function drizzleOverrideAuthStore(db: DB): OverrideAuthStore {
  const open = (id: string) =>
    and(
      eq(overrideAuthorizations.id, id),
      isNull(overrideAuthorizations.usedAt),
      isNull(overrideAuthorizations.cancelledAt),
    );
  return {
    async create(a) {
      const rows = await db
        .insert(overrideAuthorizations)
        .values({ ...a })
        .returning({ id: overrideAuthorizations.id });
      const id = rows.at(0)?.id;
      if (!id) throw new Error("override authorization not stored");
      return id;
    },
    async get(id) {
      const rows = await db
        .select()
        .from(overrideAuthorizations)
        .where(eq(overrideAuthorizations.id, id))
        .limit(1);
      const r = rows.at(0);
      return r ? fromRow(r) : null;
    },
    async consume(id, now) {
      const rows = await db
        .update(overrideAuthorizations)
        .set({ usedAt: now })
        .where(open(id))
        .returning({ id: overrideAuthorizations.id });
      return rows.length === 1;
    },
    async cancel(id, now) {
      const rows = await db
        .update(overrideAuthorizations)
        .set({ cancelledAt: now })
        .where(open(id))
        .returning({ id: overrideAuthorizations.id });
      return rows.length === 1;
    },
  };
}

/** In-memory store with the same rules, for tests. */
export function memoryOverrideAuthStore(): OverrideAuthStore & {
  rows: Map<string, OverrideAuthorization>;
} {
  const rows = new Map<string, OverrideAuthorization>();
  let seq = 0;
  return {
    rows,
    create(a) {
      seq += 1;
      const id = `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
      rows.set(id, { ...a, id });
      return Promise.resolve(id);
    },
    get(id) {
      const r = rows.get(id);
      return Promise.resolve(r ? { ...r } : null);
    },
    consume(id, now) {
      const r = rows.get(id);
      if (!r || r.usedAt || r.cancelledAt) return Promise.resolve(false);
      r.usedAt = now;
      return Promise.resolve(true);
    },
    cancel(id, now) {
      const r = rows.get(id);
      if (!r || r.usedAt || r.cancelledAt) return Promise.resolve(false);
      r.cancelledAt = now;
      return Promise.resolve(true);
    },
  };
}

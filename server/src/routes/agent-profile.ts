import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { getAgentWallet } from "../lib/agent-wallet.ts";
import {
  ProfileIncompleteError,
  profilePatchSchema,
  publicPageUrl,
  readProfileByUser,
  upsertProfile,
  viewFromRow,
} from "../lib/agent/profile-store.ts";
import { logAudit } from "../lib/audit.ts";
import { DEFAULT_CHAIN_ID } from "../lib/chains.ts";
import { logger } from "../lib/logger.ts";
import { getRequestContext } from "../lib/request-context.ts";
import { resolveUserId } from "../lib/sports/strategy-store.ts";
import { requireAuth } from "../middleware/auth.ts";
import { writeRateLimiter } from "../middleware/rate-limit.ts";

/**
 * Task 070 / AE-005, D-151 — the user's side of their agent's public page.
 *   GET/PATCH /api/agent/profile → handle, display name, bio, visibility
 * A duplicate handle answers 409 HANDLE_TAKEN. Every write is audited.
 */
export const agentProfileRouter = Router();

async function userOf(req: Request, res: Response): Promise<string | null> {
  const userId = req.privyUserId ? await resolveUserId(db, req.privyUserId) : null;
  if (!userId) res.status(409).json({ error: "User record not found.", code: "USER_NOT_FOUND" });
  return userId;
}

function fail(res: Response, err: unknown, what: string): void {
  logger.error({ err }, `agent profile ${what} failed`);
  res.status(500).json({ error: `Failed to ${what}`, code: "INTERNAL" });
}

agentProfileRouter.get("/api/agent/profile", requireAuth, async (req, res) => {
  try {
    const userId = await userOf(req, res);
    if (!userId) return;
    const row = await readProfileByUser(db, userId);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      profile: row ? viewFromRow(row) : null,
      pageUrl: row ? publicPageUrl(row.handle) : null,
    });
  } catch (err) {
    fail(res, err, "load agent profile");
  }
});

agentProfileRouter.patch("/api/agent/profile", writeRateLimiter, requireAuth, async (req, res) => {
  const parsed = profilePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: "Invalid request", code: "BAD_REQUEST", details: parsed.error.issues });
    return;
  }
  const ctx = getRequestContext(req);
  try {
    const userId = await userOf(req, res);
    if (!userId) return;
    const wallet = await getAgentWallet(req.privyUserId ?? "", DEFAULT_CHAIN_ID);
    if (!wallet) {
      res
        .status(404)
        .json({ error: "No agent wallet provisioned.", code: "AGENT_WALLET_NOT_FOUND" });
      return;
    }
    const row = await upsertProfile(db, userId, wallet.address, parsed.data);
    await logAudit({
      ...ctx,
      action: "agent_profile_update",
      outcome: "success",
      params: { patch: parsed.data },
    });
    res.json({ profile: viewFromRow(row), pageUrl: publicPageUrl(row.handle) });
  } catch (err) {
    const taken = err instanceof Error && /agent_social_profiles_handle_uq/.test(err.message);
    const incomplete = err instanceof ProfileIncompleteError;
    await logAudit({
      ...ctx,
      action: "agent_profile_update",
      outcome: taken || incomplete ? "rejected_other" : "failure",
      reason: err instanceof Error ? err.message : "unknown",
    });
    if (taken) res.status(409).json({ error: "That handle is taken.", code: "HANDLE_TAKEN" });
    else if (incomplete) res.status(400).json({ error: err.message, code: "PROFILE_INCOMPLETE" });
    else fail(res, err, "update agent profile");
  }
});

import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { env } from "../env.ts";
import { agentModeFromEnv, runAgentChat, type AgentChatEvent } from "../lib/agent-chat.ts";
import { modePolicy } from "../lib/agent/agent-mode.ts";
import { isSupportedChainId } from "../lib/chains.ts";
import { logger } from "../lib/logger.ts";
import { runSportsAgent } from "../lib/sports-agent/run.ts";
import { sportsAgentOnInfra } from "../lib/sports-agent/switch.ts";
import { requireAuth } from "../middleware/auth.ts";
import { writeRateLimiter } from "../middleware/rate-limit.ts";

export const agentChatRouter = Router();

const chatSchema = z.object({
  message: z.string().min(1).max(2000),
  sessionId: z.uuid().optional(),
  /** The user's selected chain; omitted means Arc (back-compat). */
  chainId: z.number().int().refine(isSupportedChainId, "Unsupported chainId").optional(),
  /**
   * Task 069 (V-009) — how the user entered this message. `"voice"` means
   * it was transcribed from speech, and the turn then refuses to mint a
   * confirmation for any money-moving action however the words read.
   * Omitted means typed, which is the safe default for an older client.
   */
  source: z.enum(["text", "voice"]).optional(),
  /** SEC-011 — set by a preview card's Confirm button: the preview it confirms. */
  confirmPreviewId: z.uuid().optional(),
});

/**
 * Conversational agent endpoint (Server-Sent Events).
 *
 * Streams `AgentChatEvent`s as `data:` lines: a `session` id, assistant `text`
 * deltas, `tool_start` / `tool_result` step events (which the UI renders as
 * live status + result cards), and a terminal `done`. Read tools execute
 * inline on the server's Circle wallet; money-moving tools pass the Phase 8
 * execution gate (`lib/agent/execution-gate.ts`, D-114) — preview, the
 * user's explicit "confirm", a server-minted confirmation id — with the
 * daily spending cap and the kill switch enforced in code underneath.
 * `AGENT_MODE=disabled` answers 503 `AGENT_DISABLED`.
 */
agentChatRouter.post(
  "/api/agent/chat",
  writeRateLimiter,
  requireAuth,
  async (req: Request, res: Response) => {
    const privyUserId = req.privyUserId;
    if (!privyUserId) {
      res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
      return;
    }
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Invalid request", code: "BAD_REQUEST", details: parsed.error.issues });
      return;
    }
    if (!env.ANTHROPIC_API_KEY) {
      res.status(503).json({
        error: "Agent is unavailable (ANTHROPIC_API_KEY not configured).",
        code: "ANTHROPIC_UNAVAILABLE",
      });
      return;
    }
    // Phase 8 / A-028 — AGENT_MODE=disabled turns the agent off at the door.
    if (!modePolicy(agentModeFromEnv()).enabled) {
      res.status(503).json({ error: "The agent is disabled.", code: "AGENT_DISABLED" });
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Disable proxy buffering so events flush immediately (nginx / Vercel).
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();

    const write = (event: AgentChatEvent): void => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    // `res.closed` flips to true if the client disconnects mid-stream. Reading
    // the property (rather than a local flag set in a callback) keeps the
    // checks honest to eslint's flow analysis and stops us writing to a dead
    // socket / running the agent loop for a client that's gone.
    const runChat = sportsAgentOnInfra() ? runSportsAgent : runAgentChat;
    try {
      for await (const event of runChat({
        privyUserId,
        walletAddress: req.walletAddress,
        sessionId: parsed.data.sessionId,
        message: parsed.data.message,
        chainId: parsed.data.chainId,
        spoken: parsed.data.source === "voice",
        confirmPreviewId: parsed.data.confirmPreviewId,
      })) {
        if (res.closed) break;
        write(event);
      }
    } catch (err) {
      logger.error({ err }, "agent chat stream failed");
      if (!res.closed) write({ type: "error", message: "The agent hit an unexpected error." });
    } finally {
      res.end();
    }
  },
);

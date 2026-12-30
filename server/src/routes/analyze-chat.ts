import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { env } from "../env.ts";
import { type AgentChatEvent } from "../lib/agent-chat.ts";
import { analystFailure } from "../lib/analyst-failure.ts";
import {
  guestHistory,
  GUEST_QUESTION_LIMIT,
  outcomeOf,
  REFUSALS,
  type GuestOutcome,
} from "../lib/guest-access/allowance.ts";
import { guestIdentity, newGuest, setGuestCookie } from "../lib/guest-access/identity.ts";
import { holdQuestion, remainingQuestions, settleQuestion } from "../lib/guest-access/meter.ts";
import { runHomeChat } from "../lib/home-chat/run.ts";
import { homeChatOnInfra } from "../lib/home-chat/switch.ts";
import { logger } from "../lib/logger.ts";
import {
  runResearchChat,
  UNFINISHED_LOOKUP,
  type ResearchHistoryTurn,
} from "../lib/research-chat.ts";
import { walletRateLimiter } from "../middleware/rate-limit.ts";

const bodySchema = z.object({
  message: z.string().min(1).max(2000),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().min(1).max(8000) }))
    .max(20)
    .optional(),
});

/** The analyst's events, plus what a signed-out visitor has left. */
type AnalyzeEvent = AgentChatEvent | { type: "guest_allowance"; remaining: number };

export interface AnalyzeChatDeps {
  run: typeof runResearchChat;
  hold: typeof holdQuestion;
  settle: typeof settleQuestion;
  remaining: typeof remainingQuestions;
  configured: () => boolean;
}

/**
 * GET  /api/analyze/allowance — how many questions a signed-out visitor has
 *      left. Gives a new browser the cookie its questions are counted by.
 * POST /api/analyze/chat — streaming, read-only research analyst (SSE).
 *
 * Signed out, a visitor gets three answered questions, then a
 * LOGIN_REQUIRED response the client turns into the sign-in prompt
 * (`lib/guest-access`). Only an answered question is used up: an invalid
 * request, an outage or a fault on our side gives it back. If the count
 * cannot be read the question is refused rather than let through uncounted.
 * Signed-in traffic skips all of that and rides walletRateLimiter. Mirrors
 * the agent-chat SSE framing so the client reader/renderer is shared.
 */
export function createAnalyzeChatRouter(overrides: Partial<AnalyzeChatDeps> = {}): Router {
  const deps: AnalyzeChatDeps = {
    // Asked for each question, so that unsetting the switch is the whole rollback.
    run: (params) => (homeChatOnInfra() ? runHomeChat(params) : runResearchChat(params)),
    hold: holdQuestion,
    settle: settleQuestion,
    remaining: remainingQuestions,
    configured: () => Boolean(env.ANTHROPIC_API_KEY),
    ...overrides,
  };
  const router = Router();

  router.get("/api/analyze/allowance", walletRateLimiter, async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "private, no-store");
    const known = guestIdentity(req);
    if (known.token === null) {
      setGuestCookie(res, newGuest(req).token);
      res.json({ limit: GUEST_QUESTION_LIMIT, remaining: GUEST_QUESTION_LIMIT });
      return;
    }
    try {
      res.json({ limit: GUEST_QUESTION_LIMIT, remaining: await deps.remaining(known) });
    } catch (err) {
      logger.error({ err }, "guest allowance read failed");
      res.status(503).json({ error: REFUSALS.unavailable.error, code: "UNAVAILABLE" });
    }
  });

  /** Settle a hold, trying twice: a lost write would hand the question back. */
  const settle = async (id: string, outcome: GuestOutcome): Promise<void> => {
    try {
      await deps.settle(id, outcome);
    } catch {
      try {
        await deps.settle(id, outcome);
      } catch (err) {
        logger.error({ err, outcome }, "guest question could not be settled");
      }
    }
  };

  router.post("/api/analyze/chat", walletRateLimiter, async (req: Request, res: Response) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Invalid request", code: "BAD_REQUEST", details: parsed.error.issues });
      return;
    }
    if (!deps.configured()) {
      res.status(503).json({
        error: "Research is unavailable (ANTHROPIC_API_KEY not configured).",
        code: "ANTHROPIC_UNAVAILABLE",
      });
      return;
    }

    const guest = req.privyUserId ? null : guestIdentity(req);
    let heldId: string | null = null;
    if (guest) {
      const held = await deps.hold(guest).catch((err: unknown) => {
        logger.error({ err }, "guest question could not be counted");
        return { refused: "unavailable" as const };
      });
      if ("refused" in held) {
        if (held.refused === "global_limit" || held.refused === "network_limit")
          logger.warn({ reason: held.refused }, "guest questions: ceiling reached");
        const { status, code, error } = REFUSALS[held.refused];
        res.status(status).json({ error, code });
        return;
      }
      heldId = held.id;
      // Extended for a known browser. One that came without a cookie was
      // counted against its network, and gets one for its next question.
      setGuestCookie(res, guest.token ?? newGuest(req).token);
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();

    const write = (event: AnalyzeEvent): void => {
      if (!res.closed) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    const turn = { failed: false, answerSent: false };
    let done: AgentChatEvent | null = null;
    try {
      const history: ResearchHistoryTurn[] = parsed.data.history ?? [];
      for await (const event of deps.run({
        message: parsed.data.message,
        history: guest ? guestHistory(history) : history,
      })) {
        if (res.closed) break;
        if (event.type === "text") {
          if (event.delta !== UNFINISHED_LOOKUP) turn.answerSent = true;
        } else if (event.type === "error") turn.failed = true;
        else if (event.type === "done") {
          // Held back until the question is settled, so the count that goes
          // with the answer is the stored one.
          done = event;
          continue;
        }
        write(event);
      }
    } catch (err) {
      // A visitor who left is not a fault on our side.
      if (!res.closed) turn.failed = true;
      const failure = analystFailure(err);
      if (failure.code === "provider_credit_exhausted") {
        logger.error(
          { code: failure.code },
          "Analyst unavailable. Check Anthropic billing and credits.",
        );
      } else {
        logger.error({ err }, "analyze chat stream failed");
      }
      write({ type: "error", message: failure.message });
    }
    if (guest && heldId) {
      await settle(heldId, outcomeOf(turn));
      const remaining = await deps.remaining(guest).catch(() => null);
      if (remaining !== null) write({ type: "guest_allowance", remaining });
    }
    if (done) write(done);
    res.end();
  });

  return router;
}

export const analyzeChatRouter = createAnalyzeChatRouter();

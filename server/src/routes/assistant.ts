import Anthropic from "@anthropic-ai/sdk";
import { guardInference } from "../lib/inference-gate/gate.ts";
import { Router, type Request, type Response } from "express";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client.ts";
import { assistantTurns } from "../db/schema/assistant.ts";
import { env } from "../env.ts";
import { chat } from "../lib/assistant/conversation.ts";
import type { StoppableClient } from "../lib/assistant/model-provider.ts";
import type { OperatorTurn } from "../lib/assistant/operator-turn.ts";
import { type Sourced, tablesOf } from "../lib/assistant/table.ts";
import { capabilityOn } from "../lib/capabilities.ts";
import { errorText } from "../lib/error-text.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";

/**
 * Task 032 — the analytics assistant's API, behind the operator key like
 * the other analytics endpoints (venue data is operator-only, D-139).
 *
 *   POST /api/ops/assistant       {conversationId?, message} → the checked answer, its sources and the focus
 *   GET  /api/ops/assistant/:id   the conversation's turns, to resume it on any device
 *
 * The assistant reads Mantua's analytics and can create a trade preview or
 * hand one to its confirmation screen. It cannot trade live, change
 * settings, limits, the risk policy or permissions, or see credentials.
 *
 * With `AGENT_INFRA` on, the turn runs on the shared agent infrastructure
 * (capability plan B4). Off, none of that code is loaded.
 */
export const assistantRouter = Router();

const bodySchema = z
  .object({
    conversationId: z.string().min(1).max(40).nullable().default(null),
    message: z.string().trim().min(1).max(2_000),
  })
  .strict();

/** Links an answer offers into Mantua's screens: a preview to review and confirm, a decision (Task 033). */
const linksOf = (sources: readonly { tool: string; data: unknown }[]) => {
  const out = sources.flatMap((s) => {
    const d = s.data as { confirmIn?: unknown; openIn?: unknown } | null;
    return [
      ...(typeof d?.confirmIn === "string"
        ? [{ label: "Open the trade preview to review and confirm", href: d.confirmIn }]
        : []),
      ...(typeof d?.openIn === "string" ? [{ label: "Open the decision", href: d.openIn }] : []),
    ];
  });
  return out.filter((l, i) => out.findIndex((x) => x.href === l.href) === i);
};

/** The operator's own view of the results the model was given only a view of; undefined: none. */
const tablesFor = (sources: readonly Sourced[], unread: readonly string[] | undefined) => {
  const shown = sources.filter((s) => unread?.includes(s.resultId));
  return shown.length > 0 ? tablesOf(shown) : undefined;
};
/** The same for a stored turn: its checks name the tools; a table answer already holds them. */
const storedTables = (t: { mode: string; checks: unknown; sources: unknown }) => {
  const { withheld } = t.checks as { withheld?: { tool: string }[] };
  if (t.mode === "table" || !Array.isArray(withheld)) return undefined;
  const sources = t.sources as Sourced[];
  const tools = new Set(withheld.map((w) => w.tool));
  return tablesFor(
    sources,
    sources.filter((s) => tools.has(s.tool)).map((s) => s.resultId),
  );
};

let client: StoppableClient | null = null;
const modelClient = (): StoppableClient => {
  if (client) return client;
  if (!env.ANTHROPIC_API_KEY)
    throw new Error("the assistant is unavailable: no model key is configured");
  const a = guardInference(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), {
    destination: "anthropic",
    surface: "assistant",
  });
  client = { create: (p, options) => a.messages.create(p, options) };
  return client;
};

assistantRouter.post("/api/ops/assistant", requireOpsAuth, async (req: Request, res: Response) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      code: "BAD_REQUEST",
    });
    return;
  }
  let turn: OperatorTurn | undefined;
  try {
    if (capabilityOn("AGENT_INFRA", "operator"))
      turn = (await import("../lib/assistant/operator-turn.ts")).operatorTurn(db, modelClient());
    const r = await chat(
      db,
      modelClient(),
      parsed.data.conversationId,
      parsed.data.message,
      Date.now(),
      turn?.loop,
    );
    res.json({
      conversationId: r.conversationId,
      mode: r.mode,
      text: r.text,
      sources: r.sources.map((s) => ({ resultId: s.resultId, tool: s.tool, input: s.input })),
      checks: r.checks,
      focus: r.focus,
      links: linksOf(r.sources),
      // What the model was not given, shown by Mantua itself. Absent on the existing loop.
      data: tablesFor(r.sources, r.unread),
      model: r.model,
      promptVersion: r.promptVersion,
      // Absent on the existing loop, and when there is nothing to tell.
      notice: turn?.notice() ?? undefined,
    });
  } catch (e) {
    const notice = turn?.failureNotice();
    res
      .status(503)
      .json({ error: errorText(e) + (notice ? ` ${notice}` : ""), code: "UNAVAILABLE" });
  }
});

assistantRouter.get(
  "/api/ops/assistant/:id",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const rows = await db
      .select()
      .from(assistantTurns)
      .where(eq(assistantTurns.conversationId, String(req.params["id"])))
      .orderBy(asc(assistantTurns.id));
    res.json({
      conversationId: req.params["id"],
      turns: rows.map((t) => ({
        at: t.at.toISOString(),
        message: t.message,
        text: t.answer,
        mode: t.mode,
        sources: (t.sources as { resultId: string; tool: string; input: unknown }[]).map((s) => ({
          resultId: s.resultId,
          tool: s.tool,
          input: s.input,
        })),
        focus: t.focus,
        data: storedTables(t),
      })),
    });
  },
);

/**
 * Task 032 — research findings (Task 030), events and alerts (031), and
 * the two trading-related actions the assistant has (Task 033's decision
 * actions are in tools-decisions.ts and place nothing):
 *
 *  - create_preview: Task 028's preview for a paper order, on the user's
 *    default paper account (from settings, not from chat);
 *  - start_paper_order: hands an open preview to Task 028's confirmation
 *    step. It places nothing: the user confirms in the preview screen,
 *    never by typing "yes" in chat.
 */

import { z } from "zod";
import { operatorView } from "../events/view-read.ts";
import { createPreview } from "../preview/create.ts";
import { decisionsOf, getPreview } from "../preview/store.ts";
import { latestFindings } from "../research/store-read.ts";
import type { AssistantTool } from "./registry.ts";
import { iso, pick, pickList } from "./tools-util.ts";

const confirmUrl = (id: string) => `/ops/preview?id=${encodeURIComponent(id)}`;

export const findingsTool: AssistantTool<{ gameId: string }> = {
  name: "research_findings",
  description:
    "Research findings for a game (injuries, lineups, suspensions): each claim with its sources, reliability, time, whether Mantua's inputs already hold it and whether the market moved.",
  kind: "read",
  external: true,
  input: z.object({ gameId: z.string().regex(/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/) }).strict(),
  run: async ({ gameId }, { db, now }) => ({
    gameId,
    findings: (await latestFindings(db, [gameId], now)).map((f) => ({
      key: f.key,
      status: f.status,
      claim: f.claim,
      type: f.type,
      published: iso(f.publishedMs),
      importance: f.importance,
      inMantua: f.inMantua.reflected,
      priced: f.priced.judgement,
      sources: f.sources.map((s) => `${s.outlet} (${s.tier})`),
    })),
  }),
};

export const eventsTool: AssistantTool<{ hours: number }> = {
  name: "events",
  description:
    "Recent market-moving events (news, official status changes, market and unexplained moves) with severity and what Mantua did, and the monitor's latest run.",
  kind: "read",
  external: true,
  input: z.object({ hours: z.number().int().min(1).max(168).default(24) }).strict(),
  run: async ({ hours }, { db, now }) => {
    const v = await operatorView(db, now - hours * 3_600_000);
    return {
      events: pickList(
        v.events,
        ["id", "type", "severity", "summary", "gameIds", "at", "reaction", "actions"],
        15,
      ),
      lastRun: pick(v.runs.at(0), ["at", "status", "detail"]),
    };
  },
};

export const createPreviewTool: AssistantTool<{
  contractId: string;
  kind: "market" | "limit";
  limitPrice: number | null;
  size: number | null;
}> = {
  name: "create_preview",
  description:
    "Create a trade preview for a paper order on the user's default paper account: price, size, money at risk, EV, costs, risks and portfolio impact. Paper only; nothing is placed.",
  kind: "action",
  external: false,
  input: z
    .object({
      contractId: z.string().min(1).max(128),
      kind: z.enum(["market", "limit"]).default("limit"),
      limitPrice: z.number().gt(0).lt(1).nullable().default(null),
      size: z.number().int().min(1).max(100_000).nullable().default(null),
    })
    .strict(),
  run: async (i, { db, now, accountId }) => {
    const p = await createPreview(db, { ...i, side: "yes", accountId }, now);
    return {
      ...pick(p, ["id", "call", "callNotice", "blocked", "needsPassAcknowledgement", "confirm"]),
      account: "paper",
      expiresAt: iso(p.expiresAt),
      confirmIn: confirmUrl(p.id),
    };
  },
};

export const startPaperOrderTool: AssistantTool<{ previewId: string }> = {
  name: "start_paper_order",
  description:
    "Start a paper order from a valid preview: returns the link to the preview's confirmation step, where the user reviews and confirms. Nothing is placed until the user confirms there.",
  kind: "action",
  external: false,
  input: z.object({ previewId: z.string().min(1).max(40) }).strict(),
  run: async ({ previewId }, { db, now }) => {
    const s = await getPreview(db, previewId);
    if (!s) return { error: `no trade preview ${previewId}` };
    if ((await decisionsOf(db, previewId)).length > 0)
      return { error: "this preview already has a decision: create a new one" };
    if (now > s.frozen.expiresAt) return { error: "this preview has expired: create a new one" };
    return {
      account: "paper",
      previewId,
      confirmIn: confirmUrl(previewId),
      note: "Open the preview to confirm the paper order. It is not placed until you confirm there.",
    };
  },
};

export const INFO_ACTION_TOOLS = [
  findingsTool,
  eventsTool,
  createPreviewTool,
  startPaperOrderTool,
] as const;

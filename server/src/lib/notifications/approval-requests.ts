/**
 * "Agent action requires user approval" (owner's spec, 2026-12-13; asked
 * for 2026-12-14).
 *
 * The agent cannot move money on its own: it saves a preview and waits
 * for the user's own confirming message (lib/agent/confirmation-store.ts).
 * Each saved preview is the recorded moment an approval is being asked
 * for, so that is what the notification is written from. It grants
 * nothing: confirming still happens in the chat, in the user's words.
 */
import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { chatSessions } from "../../db/schema/chat.ts";
import { PREVIEW_TTL_MS, onPreviewSaved, type Preview } from "../agent/confirmation-store.ts";
import { logger } from "../logger.ts";
import type { InboxItem } from "./inbox.ts";
import { recordInbox } from "./inbox-store.ts";

const WHAT: Record<Preview["kind"], string> = {
  market_trade: "a trade",
  combo: "a combo",
  action: "an action",
};

/**
 * @param p a preview the agent just saved
 * @returns the approval request shown under the bell
 */
export function approvalItem(p: Pick<Preview, "previewId" | "kind" | "summary">): InboxItem {
  const minutes = Math.round(PREVIEW_TTL_MS / 60_000);
  const detail =
    p.kind === "combo" && p.summary.trim() ? ` (${p.summary.trim().slice(0, 200)})` : "";
  return {
    tag: `approval:${p.previewId}`,
    topic: "approval",
    mode: "live",
    tone: "warning",
    title: "Your agent needs your approval",
    body:
      `Your agent has prepared ${WHAT[p.kind]}${detail} and is waiting for you to confirm it ` +
      `in the chat. Nothing happens until you do. The preview expires in ${String(minutes)} minutes.`,
    url: "/?open=agent",
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Start writing an approval request for every preview saved from now on. */
export function registerApprovalNotifications(db: DB): void {
  onPreviewSaved((preview) => {
    if (!UUID.test(preview.sessionId)) return;
    void db
      .select({ userId: chatSessions.userId })
      .from(chatSessions)
      .where(eq(chatSessions.id, preview.sessionId))
      .limit(1)
      .then((rows) => {
        const userId = rows.at(0)?.userId;
        if (userId) recordInbox(db, userId, approvalItem(preview));
      })
      .catch((err: unknown) => {
        logger.warn({ err }, "notifications: approval request not recorded");
      });
  });
}

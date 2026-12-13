/**
 * The Drizzle-backed notification inbox: the dispatcher's write, and the
 * three things the routes do (list, count unread, mark read).
 */
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { notifications } from "../../db/schema/notifications.ts";
import { logger } from "../logger.ts";
import { inboxView, type InboxItem, type InboxStore, type InboxView } from "./inbox.ts";

export function drizzleInboxStore(db: DB): InboxStore {
  return {
    async insert(userId, item) {
      const rows = await db
        .insert(notifications)
        .values({
          userId,
          tag: item.tag.slice(0, 160),
          topic: item.topic,
          mode: item.mode,
          tone: item.tone,
          title: item.title.slice(0, 160),
          body: item.body,
          url: item.url.slice(0, 400),
          data: item.data ?? {},
        })
        .onConflictDoNothing()
        .returning({ id: notifications.id });
      return rows.length > 0;
    },
  };
}

/** Best-effort: a notification must never fail the write that caused it. */
export function recordInbox(db: DB, userId: string, item: InboxItem): void {
  void drizzleInboxStore(db)
    .insert(userId, item)
    .catch((err: unknown) => {
      logger.warn({ err, tag: item.tag }, "notifications: inbox write failed");
    });
}

export function inboxReader(db: DB) {
  return {
    async list(userId: string, limit: number): Promise<InboxView[]> {
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, userId))
        .orderBy(desc(notifications.createdAt))
        .limit(limit);
      return rows.map(inboxView);
    },
    async unread(userId: string): Promise<number> {
      const rows = await db
        .select({ n: count() })
        .from(notifications)
        .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
      return rows.at(0)?.n ?? 0;
    },
    /** Marks the named rows read, or every unread row when `ids` is null. */
    async markRead(userId: string, ids: readonly string[] | null): Promise<number> {
      if (ids !== null && ids.length === 0) return 0;
      const rows = await db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.userId, userId),
            isNull(notifications.readAt),
            ...(ids === null ? [] : [inArray(notifications.id, [...ids])]),
          ),
        )
        .returning({ id: notifications.id });
      return rows.length;
    },
  };
}

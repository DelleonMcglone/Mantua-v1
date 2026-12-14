/**
 * The Drizzle-backed notification inbox: the dispatcher's write, and the
 * three things the routes do (list, count unread, mark read).
 */
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { notificationPreferences, notifications } from "../../db/schema/notifications.ts";
import { users } from "../../db/schema/users.ts";
import { env } from "../../env.ts";
import { logger } from "../logger.ts";
import { emailOn, emailWanted, maskEmail, sendNotificationEmail } from "./email.ts";
import {
  inboxPrefs,
  inboxView,
  inboxWanted,
  type InboxItem,
  type InboxPrefs,
  type InboxStore,
  type InboxView,
} from "./inbox.ts";

async function storedPrefs(db: DB, userId: string): Promise<unknown> {
  const rows = await db
    .select({ topics: notificationPreferences.topics })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .limit(1);
  return rows.at(0)?.topics ?? null;
}

/** The user's inbox switches: read them, or save them whole. */
export function inboxPreferences(db: DB) {
  return {
    async read(userId: string): Promise<InboxPrefs> {
      return inboxPrefs(await storedPrefs(db, userId));
    },
    async write(userId: string, prefs: InboxPrefs): Promise<InboxPrefs> {
      await merge(db, userId, prefs);
      return prefs;
    },
    /** Whether email is on, and the address it would go to (name hidden). */
    async readEmail(userId: string): Promise<{ on: boolean; address: string | null }> {
      const [stored, address] = await Promise.all([storedPrefs(db, userId), userEmail(db, userId)]);
      return { on: emailOn(stored), address: address ? maskEmail(address) : null };
    },
    async writeEmail(userId: string, on: boolean): Promise<void> {
      await merge(db, userId, { email: on });
    },
  };
}

/** Saves some keys over the user's row and keeps the rest. */
async function merge(db: DB, userId: string, keys: Record<string, boolean>): Promise<void> {
  await db
    .insert(notificationPreferences)
    .values({ userId, topics: keys })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: {
        topics: sql`${notificationPreferences.topics} || ${JSON.stringify(keys)}::jsonb`,
        updatedAt: new Date(),
      },
    });
}

async function userEmail(db: DB, userId: string): Promise<string | null> {
  const rows = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows.at(0)?.email ?? null;
}

/** Emails a stored notification when it is a kind that is emailed and the user turned email on. */
async function emailIfWanted(db: DB, userId: string, stored: unknown, item: InboxItem) {
  if (!emailWanted(item) || !emailOn(stored) || !env.RESEND_API_KEY) return;
  const to = await userEmail(db, userId);
  if (!to) return;
  const out = await sendNotificationEmail(to, item, {
    apiKey: env.RESEND_API_KEY,
    sender: env.WAITLIST_SENDER_EMAIL,
    fetch,
  });
  if ("error" in out)
    logger.warn({ error: out.error, tag: item.tag }, "notifications: email failed");
}

export function drizzleInboxStore(db: DB): InboxStore {
  return {
    async insert(userId, item) {
      const stored = await storedPrefs(db, userId);
      // A category the user switched off is not stored (an error always is).
      if (item.tone !== "error" && !inboxWanted(stored, item)) return false;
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
      if (rows.length === 0) return false;
      await emailIfWanted(db, userId, stored, item).catch((err: unknown) => {
        logger.warn({ err, tag: item.tag }, "notifications: email failed");
      });
      return true;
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

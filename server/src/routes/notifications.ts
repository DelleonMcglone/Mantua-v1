/**
 * The in-app notification inbox (owner, 2026-12-13).
 *
 * GET  /api/notifications       — this user's latest notifications and the unread count.
 * POST /api/notifications/read  — mark some (`ids`) or all (`all: true`) as read.
 * GET  /api/notifications/preferences — which categories this user keeps.
 * PATCH /api/notifications/preferences — save those switches.
 *
 * Read-only apart from the read state. Rows are written by the dispatcher
 * from recorded events (lib/push/dispatch.ts), never through this API.
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.ts";
import { ensureUser } from "../lib/users.ts";
import { registerApprovalNotifications } from "../lib/notifications/approval-requests.ts";
import { inboxPreferences, inboxReader } from "../lib/notifications/inbox-store.ts";
import { INBOX_PREF_TOPICS, type InboxPrefs, type InboxView } from "../lib/notifications/inbox.ts";
import { requireAuth } from "../middleware/auth.ts";
import { writeRateLimiter } from "../middleware/rate-limit.ts";

export interface NotificationRouteDeps {
  ensureUser: (privyUserId: string) => Promise<string>;
  list: (userId: string, limit: number) => Promise<InboxView[]>;
  unread: (userId: string) => Promise<number>;
  markRead: (userId: string, ids: readonly string[] | null) => Promise<number>;
  readPrefs: (userId: string) => Promise<InboxPrefs>;
  writePrefs: (userId: string, prefs: InboxPrefs) => Promise<InboxPrefs>;
}

// Any subset of the switches: the ones not sent keep their saved position,
// so a page loaded before a category was added still saves.
const prefsBody = z.object({
  topics: z
    .strictObject(
      Object.fromEntries(INBOX_PREF_TOPICS.map((t) => [t, z.boolean().optional()])) as Record<
        (typeof INBOX_PREF_TOPICS)[number],
        z.ZodOptional<z.ZodBoolean>
      >,
    )
    .refine((t) => Object.keys(t).length > 0),
});

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) });
const readBody = z.union([
  z.object({ all: z.literal(true) }),
  z.object({ ids: z.array(z.uuid()).min(1).max(100) }),
]);

export function createNotificationsRouter(overrides: Partial<NotificationRouteDeps> = {}): Router {
  const prefs = inboxPreferences(db);
  const deps: NotificationRouteDeps = {
    ensureUser,
    ...inboxReader(db),
    readPrefs: (userId) => prefs.read(userId),
    writePrefs: (userId, next) => prefs.write(userId, next),
    ...overrides,
  };
  const router = Router();
  const bad = (res: Response) =>
    res.status(400).json({ error: "Invalid request", code: "BAD_REQUEST" });

  router.get("/api/notifications", requireAuth, async (req: Request, res: Response) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) return bad(res);
    const userId = await deps.ensureUser(req.privyUserId ?? "");
    const [items, unread] = await Promise.all([
      deps.list(userId, parsed.data.limit),
      deps.unread(userId),
    ]);
    res.setHeader("Cache-Control", "no-store");
    res.json({ items, unread });
  });

  router.post(
    "/api/notifications/read",
    requireAuth,
    writeRateLimiter,
    async (req: Request, res: Response) => {
      const parsed = readBody.safeParse(req.body);
      if (!parsed.success) return bad(res);
      const userId = await deps.ensureUser(req.privyUserId ?? "");
      const marked = await deps.markRead(userId, "ids" in parsed.data ? parsed.data.ids : null);
      res.json({ ok: true, marked, unread: await deps.unread(userId) });
    },
  );

  router.get("/api/notifications/preferences", requireAuth, async (req: Request, res: Response) => {
    const userId = await deps.ensureUser(req.privyUserId ?? "");
    res.setHeader("Cache-Control", "no-store");
    res.json({ topics: await deps.readPrefs(userId) });
  });

  router.patch(
    "/api/notifications/preferences",
    requireAuth,
    writeRateLimiter,
    async (req: Request, res: Response) => {
      const parsed = prefsBody.safeParse(req.body);
      if (!parsed.success) return bad(res);
      const userId = await deps.ensureUser(req.privyUserId ?? "");
      const next = { ...(await deps.readPrefs(userId)) };
      for (const t of INBOX_PREF_TOPICS) {
        const v = parsed.data.topics[t];
        if (v !== undefined) next[t] = v;
      }
      res.json({ ok: true, topics: await deps.writePrefs(userId, next) });
    },
  );

  return router;
}

export const notificationsRouter = createNotificationsRouter();

// From here on, every preview the agent saves asks the user under the bell.
registerApprovalNotifications(db);

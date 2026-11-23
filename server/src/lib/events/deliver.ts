/**
 * Task 031 — delivering alerts. In-app: every alert is shown the moment
 * it is stored (the ops events page and the user's alert list). Phone
 * push: due alerts (their quiet hours or hourly hold over) at or above
 * the user's push priority go through the existing web-push dispatch,
 * once per alert. Email: there is no email provider in Mantua, so an
 * email-enabled user's alert records that it could not be sent. Every
 * attempt is recorded, insert-only.
 */

import type { DB } from "../../db/client.ts";
import { notifyUser, type DispatchDeps } from "../push/dispatch.ts";
import { alertSettingsOf, dueAlerts } from "./log-read.ts";
import { saveDelivery } from "./store.ts";

export const OPERATOR = "operator";
const RANK = { low: 0, medium: 1, high: 2 } as const;

/**
 * @param db the Drizzle client
 * @param push the web-push dispatch (keys null when push is not configured)
 * @param now unix ms
 * @returns how many alerts were pushed, held back by settings, or failed
 */
export async function deliverDue(
  db: DB,
  push: DispatchDeps,
  now: number,
): Promise<{ pushed: number; skipped: number; failed: number }> {
  const r = { pushed: 0, skipped: 0, failed: 0 };
  for (const a of await dueAlerts(db, "push", now)) {
    if (a.userId === OPERATOR) {
      await saveDelivery(
        db,
        a.id,
        "push",
        now,
        "not_applicable",
        "operator alerts are shown in-app only",
      );
      continue;
    }
    const { settings } = await alertSettingsOf(db, a.userId);
    const priority = a.priority as keyof typeof RANK;
    if (!settings.push || RANK[priority] < RANK[settings.minPushPriority]) {
      await saveDelivery(
        db,
        a.id,
        "push",
        now,
        "off",
        `push ${settings.push ? `is for ${settings.minPushPriority} priority and above` : "is off"} in the user's settings`,
      );
      r.skipped += 1;
      continue;
    }
    const sent = await notifyUser(push, a.userId, {
      topic: "games",
      tag: `event-alert:${String(a.id)}`,
      title: a.title.slice(0, 120),
      body: [...(a.happened as string[]).slice(0, 2), ...(a.mantuaDid as string[]).slice(0, 1)]
        .join(" · ")
        .slice(0, 240),
      url: a.link,
      urgency: priority === "high" ? "high" : "normal",
      ttlSeconds: 3600,
    }).catch((e: unknown) => ({
      outcome: "error",
      sent: 0,
      gone: 0,
      failed: 1,
      detail: e instanceof Error ? e.message : String(e),
    }));
    await saveDelivery(
      db,
      a.id,
      "push",
      now,
      sent.outcome,
      `sent ${String(sent.sent)}, failed ${String(sent.failed)}`,
    );
    if (sent.sent > 0) r.pushed += 1;
    else r.failed += sent.outcome === "sent" ? 1 : 0;
  }
  for (const a of await dueAlerts(db, "email", now)) {
    const { settings } =
      a.userId === OPERATOR ? { settings: { email: false } } : await alertSettingsOf(db, a.userId);
    await saveDelivery(
      db,
      a.id,
      "email",
      now,
      settings.email ? "unavailable" : "off",
      settings.email
        ? "no email provider is configured in Mantua"
        : "email is off in the user's settings",
    );
  }
  return r;
}

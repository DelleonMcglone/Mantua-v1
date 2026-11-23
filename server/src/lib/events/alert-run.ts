/**
 * Task 031 — a run's alerts for every recipient: the operator (in-app,
 * the ops events page) and each user who saved alert settings. What Mantua
 * did comes from the routing outcomes; what an event affects, from its
 * games and the open positions' exposure. Every stored alert is shown
 * in-app at once.
 */

import type { DB } from "../../db/client.ts";
import { eventAlertSettings } from "../../db/schema/event-alerts.ts";
import { buildAlerts, type Alert } from "./alerts.ts";
import type { Done } from "./apply.ts";
import { OPERATOR } from "./deliver.ts";
import { alertSettingsOf, priorAlerts } from "./log-read.ts";
import { saveAlerts, saveDelivery, type Logged } from "./store.ts";

/**
 * @param db the Drizzle client
 * @param runId the run
 * @param events this run's events
 * @param done the routing outcomes
 * @param exposure each position game's exposure in words
 * @param now unix ms
 * @returns every alert made
 */
export async function alertAll(
  db: DB,
  runId: string,
  events: readonly Logged[],
  done: readonly Done[],
  exposure: ReadonlyMap<string, string>,
  now: number,
): Promise<Alert[]> {
  const did = new Map<string, string[]>();
  for (const d of done) did.set(d.action.eventId, [...(did.get(d.action.eventId) ?? []), d.said]);
  const affects = new Map(
    events.map((e) => [
      e.id,
      [
        `games ${e.entities.gameIds.join(", ")}`,
        ...e.entities.gameIds.flatMap((g) => (exposure.has(g) ? [exposure.get(g) ?? ""] : [])),
      ],
    ]),
  );
  const users = (
    await db.selectDistinct({ u: eventAlertSettings.userId }).from(eventAlertSettings)
  ).map((r) => r.u);
  const alerts: Alert[] = [];
  for (const user of [OPERATOR, ...users]) {
    const { settings } = await alertSettingsOf(db, user);
    const made = buildAlerts(
      user,
      events,
      did,
      affects,
      await priorAlerts(db, user, now - 86_400_000),
      settings,
      now,
    );
    for (const id of await saveAlerts(db, runId, made))
      await saveDelivery(db, id, "in_app", now, "shown", "listed in the app");
    alerts.push(...made);
  }
  return alerts;
}

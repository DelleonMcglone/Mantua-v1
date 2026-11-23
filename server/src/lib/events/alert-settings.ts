/**
 * Task 031 — per-user alert settings, stored as versions (insert-only,
 * `event_alert_settings`): channels (in-app always; phone push; email),
 * the lowest priority pushed, quiet hours with their time zone, the
 * bundling window and an hourly limit. High-priority alerts override
 * quiet hours and the limit. Pure helpers.
 */

import { z } from "zod";

export const alertSettingsSchema = z
  .object({
    push: z.boolean(),
    email: z.boolean(),
    minPushPriority: z.enum(["high", "medium"]),
    quietHours: z
      .object({
        start: z.string().regex(/^\d\d:\d\d$/),
        end: z.string().regex(/^\d\d:\d\d$/),
        timeZone: z.string().min(1).max(64),
      })
      .strict()
      .nullable(),
    bundleMinutes: z.number().int().min(1).max(120),
    maxPerHour: z.number().int().min(1).max(60),
  })
  .strict();
export type AlertSettings = z.infer<typeof alertSettingsSchema>;

/** Used until a user saves settings: in-app and push for high, quiet 22:00–07:00 Eastern. */
export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  push: true,
  email: false,
  minPushPriority: "high",
  quietHours: { start: "22:00", end: "07:00", timeZone: "America/New_York" },
  bundleMinutes: 15,
  maxPerHour: 6,
};

const minutesIn = (ms: number, timeZone: string): number => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return n("hour") * 60 + n("minute");
};
const hm = (s: string): number => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/**
 * @param ms a time
 * @param q the quiet hours, or null for none
 * @returns when the quiet hours containing `ms` end, or null when `ms` is outside them
 */
export function quietUntil(ms: number, q: AlertSettings["quietHours"]): number | null {
  if (!q) return null;
  const now = minutesIn(ms, q.timeZone);
  const start = hm(q.start);
  const end = hm(q.end);
  const inside = start <= end ? now >= start && now < end : now >= start || now < end;
  if (!inside) return null;
  const left = (end - now + 1440) % 1440;
  return ms + left * 60_000 - (ms % 60_000);
}

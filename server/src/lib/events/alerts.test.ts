/**
 * Task 031 — alerts: bundling, one alert per event, priority, quiet hours
 * with the high-priority override, the hourly limit, and the content
 * (what happened, what it affects, what Mantua did, a link).
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alertSettingsSchema,
  DEFAULT_ALERT_SETTINGS,
  quietUntil,
  type AlertSettings,
} from "./alert-settings.ts";
import { buildAlerts, type Prior } from "./alerts.ts";
import type { MonitoredEvent, Severity } from "./types.ts";

const NOON_ET = Date.parse("2026-11-29T17:00:00Z");
const NIGHT_ET = Date.parse("2026-11-30T04:00:00Z");
const S: AlertSettings = { ...DEFAULT_ALERT_SETTINGS, maxPerHour: 2 };
const ev = (id: string, severity: Severity, game = "G1"): MonitoredEvent => ({
  id,
  type: "injury_status",
  severity,
  severityRule: "S-6 news or status",
  entities: { gameIds: [game], teamKeys: [], playerIds: [], contractIds: [] },
  eventMs: NOON_ET,
  publishedMs: NOON_ET,
  detectedMs: NOON_ET,
  signals: [],
  reaction: { movePoints: null, judgement: "no_market_data" },
  summary: `event ${id}`,
});
const did = new Map([
  ["E-1", ["re-assessed tok-g1: Actionable → Investigate", "invalidated preview PV-1"]],
]);
const affects = new Map([["E-1", ["game G1", "paper position on G1: +$12 home / −$8 away"]]]);
const run = (events: MonitoredEvent[], prior: Prior[] = [], now = NOON_ET, s = S) =>
  buildAlerts("u1", events, did, affects, prior, s, now);

test("events on one game in a run are one alert with the highest priority; low events are not alerted", () => {
  const a = run([
    ev("E-1", "medium"),
    ev("E-2", "high"),
    ev("E-3", "low"),
    ev("E-4", "medium", "G2"),
  ]);
  assert.equal(a.length, 2);
  assert.equal(a[0]?.priority, "high");
  assert.deepEqual(a[0]?.eventIds, ["E-1", "E-2"]);
  assert.deepEqual(a[0]?.mantuaDid, [
    "re-assessed tok-g1: Actionable → Investigate",
    "invalidated preview PV-1",
    "logged the event",
  ]);
  assert.match(a[0]?.affects.join() ?? "", /paper position on G1/);
  assert.equal(a[0]?.link, "/ops/events?event=E-1");
});

test("an event alerts once; a new version alerts again only when its severity rose", () => {
  const prior: Prior[] = [
    { eventId: "E-1", severity: "medium", gameIds: ["G1"], createdMs: NOON_ET - 7_200_000 },
  ];
  assert.deepEqual(run([ev("E-1", "medium")], prior), []);
  assert.equal(run([ev("E-1", "high")], prior).length, 1);
});

test("a medium event soon after an alert on the same game is bundled into it", () => {
  const prior: Prior[] = [
    { eventId: "E-9", severity: "medium", gameIds: ["G1"], createdMs: NOON_ET - 300_000 },
  ];
  assert.equal(run([ev("E-1", "medium")], prior)[0]?.mode, "bundled");
  assert.equal(run([ev("E-1", "high")], prior)[0]?.mode, "new", "high is never only bundled");
});

test("quiet hours hold medium alerts until they end; high overrides them", () => {
  const [m] = run([ev("E-1", "medium")], [], NIGHT_ET);
  assert.equal(m.deliverAfterMs, Date.parse("2026-11-30T12:00:00Z"), "07:00 Eastern");
  const [h] = run([ev("E-1", "high")], [], NIGHT_ET);
  assert.equal(h.deliverAfterMs, NIGHT_ET);
  assert.equal(quietUntil(NOON_ET, S.quietHours), null);
  assert.equal(quietUntil(NOON_ET, null), null);
});

test("over the hourly limit, medium alerts wait an hour; high ones do not", () => {
  const prior: Prior[] = [
    { eventId: "E-7", severity: "medium", gameIds: ["G7"], createdMs: NOON_ET - 1_000_000 },
    { eventId: "E-8", severity: "medium", gameIds: ["G8"], createdMs: NOON_ET - 2_000_000 },
  ];
  assert.equal(run([ev("E-1", "medium")], prior)[0]?.deliverAfterMs, NOON_ET + 3_600_000);
  assert.equal(run([ev("E-1", "high")], prior)[0]?.deliverAfterMs, NOON_ET);
});

test("alert settings are strict: channels, push priority, quiet hours, bundling and a limit", () => {
  assert.equal(alertSettingsSchema.safeParse(DEFAULT_ALERT_SETTINGS).success, true);
  assert.equal(
    alertSettingsSchema.safeParse({ ...DEFAULT_ALERT_SETTINGS, live: true }).success,
    false,
  );
  assert.equal(
    alertSettingsSchema.safeParse({ ...DEFAULT_ALERT_SETTINGS, minPushPriority: "low" }).success,
    false,
  );
  assert.equal(
    alertSettingsSchema.safeParse({
      ...DEFAULT_ALERT_SETTINGS,
      quietHours: { start: "25", end: "07:00", timeZone: "UTC" },
    }).success,
    false,
  );
});

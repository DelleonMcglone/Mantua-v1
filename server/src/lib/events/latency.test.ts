/**
 * Task 031 — latency against its targets, the stalled-monitor check, and
 * a Task 028 preview made invalid by an event on its game.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { validity } from "../preview/freeze.ts";
import { behindAlert, runLatency, stalled } from "./latency.ts";
import { S1 } from "./settings.ts";
import type { Logged } from "./store.ts";

const s = S1();
const T = Date.parse("2026-11-29T15:00:00Z");
const ev = (stream: "news" | "status" | "market", lagMin: number, id = "E-1"): Logged => ({
  id,
  key: id,
  version: 1,
  type: "injury_status",
  severity: "medium",
  severityRule: "S-6",
  entities: { gameIds: ["G1"], teamKeys: [], playerIds: [], contractIds: [] },
  eventMs: T - lagMin * 60_000,
  publishedMs: T - lagMin * 60_000,
  detectedMs: T,
  signals: [
    {
      stream,
      type: "injury_status",
      source: { kind: "x", id: "x", tier: null, url: null },
      entities: { gameIds: ["G1"], teamKeys: [], playerIds: [], contractIds: [] },
      statusClass: null,
      position: null,
      eventMs: T,
      publishedMs: T,
      detectedMs: T,
      magnitude: null,
      measure: null,
      venue: null,
      detail: "",
    },
  ],
  reaction: { movePoints: null, judgement: "no_market_data" },
  summary: "",
});

test("latency per stream against targets; slow detection is reported behind", () => {
  const ok = runLatency([ev("news", 5), ev("status", 10, "E-2"), ev("market", 2, "E-3")], [], s);
  assert.deepEqual([ok.news.p95, ok.status.p95, ok.market.p95], [5, 10, 2]);
  assert.deepEqual(ok.behind, []);
  const slow = runLatency([ev("news", 40)], [], s);
  assert.deepEqual(slow.behind, ["news: 95th percentile 40 min, target 15"]);
});

test("no run for longer than the limit is stalled, and the operator gets a high alert", () => {
  assert.equal(stalled(null, T, s), null);
  assert.equal(stalled(T - 10 * 60_000, T, s), null);
  assert.match(stalled(T - 45 * 60_000, T, s) ?? "", /no event monitor run for 45 minutes/);
  const a = behindAlert(["no event monitor run for 45 minutes (limit 30)"], T);
  assert.equal(a.priority, "high");
  assert.equal(a.userId, "operator");
});

test("an event on its game makes a trade preview invalid (Task 028)", () => {
  const frozen = { expiresAt: T + 60_000, worstPrice: 0.5, specVersion: 1, call: "Wait" };
  const now = {
    at: T,
    worstPrice: 0.5,
    stale: false,
    staleReasons: [],
    specVersion: 1,
    call: "Wait",
    status: "open",
  };
  assert.equal(validity(frozen, now, 0.01).valid, true);
  const v = validity(
    frozen,
    { ...now, events: ["ESPN lists Carson Beck (QB) as out. (event E-1)"] },
    0.01,
  );
  assert.equal(v.valid, false);
  assert.deepEqual(v.reasons, [
    "an event affected this game: ESPN lists Carson Beck (QB) as out. (event E-1)",
  ]);
});

/**
 * Task 030 — the decision rules: alerts, Investigate and Wait
 * re-evaluation, and nothing else.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { actionsFor, importanceOf, type OpenCall } from "./rules.ts";
import type { Finding } from "./types.ts";

const T = Date.parse("2026-11-27T12:00:00Z");
const K = Date.parse("2026-11-29T21:25:00Z");
const f = (over: Partial<Finding> = {}): Finding => ({
  key: "F-1",
  version: 1,
  status: "active",
  claim: "ESPN lists Carson Beck as out.",
  type: "injury_status",
  entities: { gameIds: ["2026_12_WAS_ARI"], teamKeys: ["nfl:ARI"], playerIds: ["00-0041561"] },
  publishedMs: T,
  retrievedMs: T,
  sources: [
    {
      recordId: "r",
      sourceId: "espn_site",
      url: null,
      outlet: "ESPN",
      tier: "established",
      publishedMs: T,
      excerpt: "",
    },
  ],
  statusClass: "out",
  inMantua: { reflected: "no", detail: "Mantua's input says Questionable" },
  priced: {
    judgement: "no_market_data",
    movePoints: null,
    venue: null,
    fromMs: null,
    toMs: null,
    threshold: 0.02,
  },
  ...over,
});
const kick = new Map([["2026_12_WAS_ARI", K]]);
const call = (c: OpenCall["call"]): OpenCall => ({
  contractId: "tok-ari",
  side: "yes",
  gameId: "2026_12_WAS_ARI",
  call: c,
});

test("importance: a quarterback or an official out is high; coaching is low", () => {
  assert.equal(importanceOf(f(), ["QB"]), "high");
  assert.equal(importanceOf(f(), ["WR"]), "medium");
  assert.equal(
    importanceOf(f({ sources: [{ ...f().sources[0], tier: "official" }] }), ["WR"]),
    "high",
  );
  assert.equal(importanceOf(f({ type: "coaching" }), ["QB"]), "low");
});

test("R-1 alerts, R-2 sends an open call to Investigate, R-3 re-evaluates a wait", () => {
  const a = actionsFor(f(), "high", kick, [call("Actionable"), call("Wait")]);
  assert.deepEqual(
    a.map((x) => x.rule),
    ["R-1", "R-2", "R-2", "R-3"],
  );
  const alert = a[0];
  assert.ok(alert.kind === "alert" && alert.detail.includes("F-1"));
});

test("nothing happens when Mantua already has it, after kickoff, or for a retracted finding", () => {
  const inMantua = f({ inMantua: { reflected: "yes", detail: "" } });
  assert.deepEqual(actionsFor(inMantua, "high", kick, [call("Actionable")]), []);
  assert.deepEqual(actionsFor(f({ publishedMs: K + 1 }), "high", kick, [call("Wait")]), []);
  assert.deepEqual(actionsFor(f({ status: "retracted" }), "high", kick, [call("Wait")]), []);
  assert.deepEqual(
    actionsFor(f(), "low", kick, [call("Wait")]).filter((x) => x.rule === "R-3"),
    [],
  );
});

test("an official medium finding already in Mantua still re-evaluates a wait, and nothing else", () => {
  const off = f({
    inMantua: { reflected: "yes", detail: "" },
    sources: [{ ...f().sources[0], tier: "official" }],
  });
  assert.deepEqual(
    actionsFor(off, "medium", kick, [call("Wait"), call("Actionable")]).map((x) => x.rule),
    ["R-3"],
  );
});

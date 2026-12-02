/**
 * Task 030 — the evaluation: faithfulness re-checked on stored findings
 * and summaries, the hand-check sample spread across types, and
 * timeliness against official release times.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { faithfulness, handCheckSample, HAND_CHECK_N, timeliness } from "./eval.ts";
import type { Stored } from "./store-read.ts";
import { FINDING_TYPES } from "./types.ts";

const T = Date.parse("2026-11-27T20:00:00Z");
const f = (key: string, over: Partial<Stored> = {}): Stored => ({
  key,
  version: 1,
  status: "active",
  claim: "ESPN lists Carson Beck as out.",
  type: "injury_status",
  entities: { gameIds: ["G"], teamKeys: ["nfl:ARI"], playerIds: ["P"] },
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
      excerpt: "Carson Beck (QB) status: Out.",
    },
  ],
  statusClass: "out",
  inMantua: { reflected: "no", detail: "" },
  priced: {
    judgement: "no_market_data",
    movePoints: null,
    venue: null,
    fromMs: null,
    toMs: null,
    threshold: 0.02,
  },
  importance: "high",
  recordedMs: T,
  ...over,
});

test("faithfulness passes faithful findings and counts what fails", () => {
  const r = faithfulness(
    [f("A"), f("B", { claim: "ESPN lists Carson Beck as expected to play." })],
    [
      [
        { text: "ESPN lists Carson Beck as out.", findingIds: ["A"] },
        { text: "Beck is a lock.", findingIds: ["A"] },
      ],
    ],
  );
  assert.equal(r.findings.passed, 1);
  assert.equal(r.findings.failures[0]?.key, "B v1");
  assert.equal(r.sentences.n, 2);
  assert.ok(r.sentences.failed >= 1);
});

test("the hand-check sample takes each type in turn, up to 30", () => {
  const many = Array.from({ length: 60 }, (_, i) =>
    f(`K${String(i)}`, { type: FINDING_TYPES[i % 3], publishedMs: T + i }),
  );
  const s = handCheckSample(many);
  assert.equal(s.length, HAND_CHECK_N);
  assert.deepEqual(
    s.slice(0, 3).map((x) => x.type),
    ["injury_status", "lineup", "coaching"],
  );
  assert.equal(handCheckSample([f("only")]).length, 1);
});

test("timeliness measures first sight against the official release, and counts misses", () => {
  const official = T + 3_600_000;
  const r = timeliness(
    [
      { gameId: "G", playerId: "P", officialMs: official, label: "Beck out" },
      { gameId: "G", playerId: "Q", officialMs: official, label: "Other out" },
    ],
    [
      f("A", { recordedMs: T + 600_000 }),
      f("A", { version: 2, recordedMs: T + 7_200_000 }),
      f("C", {
        statusClass: "available",
        entities: { gameIds: ["G"], teamKeys: [], playerIds: ["Q"] },
      }),
    ],
  );
  assert.equal(r.events[0]?.minutes, -50, "seen 50 minutes before the official release");
  assert.equal(r.missed, 1, "a finding of the wrong status is not the event");
  assert.equal(r.beforeOfficial, 1);
  assert.equal(r.medianMinutes, -50);
});

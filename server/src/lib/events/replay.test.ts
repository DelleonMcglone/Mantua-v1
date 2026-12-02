/**
 * Task 031 — the replay evaluation on a fixture week: a quarterback ruled
 * out is detected before kickoff (recall), a backup's designation with no
 * market reaction counts as a false alert, and latency stays within one
 * tick.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { StatusObservation } from "./detect-status.ts";
import { KICK, NOW, obs } from "./events-fake.ts";
import { replay } from "./replay.ts";
import { scoreReplay } from "./replay-score.ts";
import { S1 } from "./settings.ts";

const s = S1();
const backup: StatusObservation = {
  ...obs("questionable", NOW - 3_600_000),
  playerId: "00-WR",
  playerName: "Backup",
  position: "WR",
  id: "report:wr",
};
const qbOut = { ...obs("out", NOW - 2 * 3_600_000), id: "report:qb" };

test("replay detects the known quarterback event before kickoff, within one tick", () => {
  const versions = replay(
    NOW - 6 * 3_600_000,
    NOW,
    [qbOut, backup],
    [],
    new Map([["G1", KICK]]),
    new Map([["00-QB", "QB"]]),
    s,
  );
  const score = scoreReplay(
    versions,
    [
      {
        gameId: "G1",
        playerId: "00-QB",
        publishedMs: qbOut.publishedMs,
        kickoffMs: KICK,
        label: "Carson Beck out",
      },
    ],
    [],
    s,
  );
  assert.equal(score.known, 1);
  assert.equal(score.recall, 1);
  assert.deepEqual(score.missed, []);
  assert.ok((score.latencyMinutes.max ?? 99) <= 10);
  assert.equal(score.events.total, 2);
});

test("an alert-worthy event matching no known event and moving nothing is a false alert", () => {
  const out = { ...backup, position: "QB", playerId: "00-QB2" }; // questionable: high (S-1), not a known "out"
  const versions = replay(
    NOW - 6 * 3_600_000,
    NOW,
    [out],
    [],
    new Map([["G1", KICK]]),
    new Map(),
    s,
  );
  const score = scoreReplay(versions, [], [], s);
  assert.equal(score.alertWorthy, 1);
  assert.equal(score.falseAlerts, 1);
  assert.equal(score.falseAlertRate, 1);
});

test("a missed known event is named", () => {
  const score = scoreReplay(
    [],
    [
      {
        gameId: "G1",
        playerId: "00-QB",
        publishedMs: NOW,
        kickoffMs: KICK,
        label: "Carson Beck out",
      },
    ],
    [],
    s,
  );
  assert.equal(score.recall, 0);
  assert.deepEqual(score.missed, ["Carson Beck out"]);
});

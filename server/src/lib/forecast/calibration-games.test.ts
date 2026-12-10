/**
 * Task 119 — one forecast a game for the calibration record, the matched
 * Brier pair's label against chance, and the held ledger read.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { calibrationSummary } from "./calibration-tool.ts";
import { pairScores } from "./calibration-pair.ts";
import { heldRead } from "./calibration-tool-production.ts";
import { rec } from "./fixture.ts";

const NOW = Date.parse("2026-12-10T05:00:00Z");
const at = (iso: string) => new Date(iso);

void describe("one forecast a game", () => {
  void it("counts a game once however often it was analysed, by its last forecast", () => {
    const s = calibrationSummary(
      [
        rec({
          id: "a1",
          providerEventId: "g1",
          agentBps: 5500,
          createdAt: at("2026-10-20T00:00:00Z"),
        }),
        rec({
          id: "a2",
          providerEventId: "g1",
          agentBps: 7200,
          createdAt: at("2026-10-24T00:00:00Z"),
        }),
        // The same game from the away side, earlier: the home side lost it at 30%.
        rec({
          id: "a3",
          providerEventId: "g1",
          outcomeIndex: 1,
          agentBps: 3000,
          outcome: 0,
          createdAt: at("2026-10-22T00:00:00Z"),
        }),
      ],
      NOW,
    );
    assert.equal(s.sample?.games, 1);
    const used = s.bins.filter((b) => b.count > 0);
    assert.deepEqual(
      used.map((b) => [b.fromBps, b.meanPredictedBps, b.hitRateBps]),
      [[7000, 7200, 10_000]],
    );
  });

  void it("turns an away-side forecast to the home team", () => {
    // Away at 30% with a 40% line, away lost: home at 70% against 60%, home won.
    const s = calibrationSummary(
      [rec({ id: "a", outcomeIndex: 1, agentBps: 3000, referenceBookBps: 4000, outcome: 0 })],
      NOW,
    );
    const [band] = s.bins.filter((b) => b.count > 0);
    assert.deepEqual([band.fromBps, band.hitRateBps], [7000, 10_000]);
    assert.deepEqual([s.scores?.mantuaBrier, s.scores?.referenceBrier], [0.09, 0.16]);
  });

  void it("does not let a forecast made after kickoff stand for the game", () => {
    const s = calibrationSummary(
      [
        rec({ id: "early", providerEventId: "g1", agentBps: 6000 }),
        rec({
          id: "late",
          providerEventId: "g1",
          agentBps: 9900,
          afterKickoff: true,
          createdAt: at("2026-10-25T18:00:00Z"),
        }),
        rec({ id: "open1", providerEventId: "g2", outcome: null }),
        rec({ id: "open2", providerEventId: "g2", outcome: null }),
        rec({ id: "live", providerEventId: "g3", outcome: null, afterKickoff: true }),
      ],
      NOW,
    );
    assert.equal(s.bins.find((b) => b.count > 0)?.meanPredictedBps, 6000);
    // Two open rows of one game are one pending game; a live-only game is none.
    assert.equal(s.sample?.pending, 1);
  });
});

const games = (n: number, agentBps: number, referenceBookBps: number) =>
  Array.from({ length: n }, (_, i) =>
    rec({ id: `g${String(i)}`, agentBps, referenceBookBps, outcome: i % 5 < 3 ? 1 : 0 }),
  );

void describe("pairScores", () => {
  void it("names no direction for a hair's difference on a large sample", () => {
    // 60% of 150 games won: 60.5% against 60% is no real difference.
    const s = pairScores(games(150, 6050, 6000), 100);
    assert.equal(s?.label, "within the noise");
    assert.ok(s.difference && s.difference.lo <= 0 && s.difference.hi >= 0);
  });

  void it("names a direction only beyond chance, and never under the minimum", () => {
    // The home team wins 60%: 60% is far better than 95% on every game.
    assert.equal(pairScores(games(150, 6000, 9500), 100)?.label, "agent better");
    assert.equal(pairScores(games(150, 9500, 6000), 100)?.label, "agent worse");
    assert.equal(pairScores(games(99, 6000, 9500), 100)?.label, "too few to judge");
    assert.equal(pairScores([], 100), null);
  });
});

void describe("heldRead", () => {
  void it("reads once a minute, whatever is asked, and does not keep a failure", async () => {
    let reads = 0;
    let fail = true;
    let now = 0;
    const read = heldRead(
      () => {
        reads += 1;
        return fail ? Promise.reject(new Error("down")) : Promise.resolve([rec({ id: "a" })]);
      },
      () => now,
    );
    await assert.rejects(read(), /down/);
    fail = false;
    assert.equal((await read()).length, 1);
    await read();
    assert.equal(reads, 2);
    now = 60_000;
    await read();
    assert.equal(reads, 3);
  });
});

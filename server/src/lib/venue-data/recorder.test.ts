import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { KICK, setup } from "./feed-fake.ts";
import { RECORDER, recorderWindow, worthRecording } from "./recorder.ts";
import { runFeed } from "./runner.ts";

const H = 3_600_000;

void describe("venue-gap recorder settings", () => {
  void it("matches the pre-registration: 48 h before kickoff, books under 60 s", () => {
    assert.equal(RECORDER.beforeKickoffMs, 48 * H);
    // Both venues are read more often than the plan's 60 s freshness limit.
    assert.equal(RECORDER.kalshiRefreshMs, 10_000);
    assert.equal(RECORDER.polymarketRefreshMs, 30_000);
    assert.equal(RECORDER.snapshotMinIntervalMs, 60_000);
  });
  void it("discovers games kicking off in the next 48 h and games still in play", () => {
    assert.deepEqual(recorderWindow(10 * H), { from: 6 * H, to: 58 * H });
  });
});

void describe("worthRecording", () => {
  const run = 6 * H;
  void it("a game whose 48 h window opens during the run is worth it", () => {
    assert.equal(worthRecording([100 * H], 100 * H - 48 * H - run + 1, run), true);
  });
  void it("a game more than 48 h past the run's end is not", () => {
    assert.equal(worthRecording([100 * H], 100 * H - 48 * H - run - 1, run), false);
  });
  void it("a game still in play is; one over for more than four hours is not", () => {
    assert.equal(worthRecording([100 * H], 103 * H, run), true);
    assert.equal(worthRecording([100 * H], 104 * H + 1, run), false);
  });
  void it("no game, nothing to record", () => {
    assert.equal(worthRecording([], 0, run), false);
  });
});

void describe("runFeed with a shorter refresh (the recorder's polling)", () => {
  void it("refreshes and beats every refreshEveryMs instead of every minute", async () => {
    const h = setup(KICK - H);
    h.setBooks(
      Object.fromEntries(h.ids.map((id) => [id, { bid: "0.40", ask: "0.42", hash: "a" }])),
    );
    const r = await runFeed(h.feed, {
      now: h.now,
      sleep: (ms) => {
        h.tick(ms);
        return Promise.resolve();
      },
      durationMs: 60_000,
      refreshEveryMs: RECORDER.kalshiRefreshMs,
      window: () => ({ from: KICK - 1, to: KICK + 1 }),
    });
    assert.equal(r.refreshes, 6);
    assert.equal(h.sink.heartbeats.length, 6);
  });
});

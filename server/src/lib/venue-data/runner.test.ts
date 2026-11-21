import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { KICK, setup } from "./feed-fake.ts";
import { runFeed } from "./runner.ts";

void describe("runFeed (Task 012 runner schedule)", () => {
  void it("discovers once, refreshes and beats every minute, then stops at the deadline", async () => {
    const h = setup(KICK - 3_600_000);
    h.setBooks(
      Object.fromEntries(h.ids.map((id) => [id, { bid: "0.40", ask: "0.42", hash: "a" }])),
    );
    const r = await runFeed(h.feed, {
      now: h.now,
      sleep: (ms) => {
        h.tick(ms);
        return Promise.resolve();
      },
      durationMs: 180_000,
      window: () => ({ from: KICK - 1, to: KICK + 1 }),
    });
    assert.equal(r.discoveries, 1);
    assert.equal(r.refreshes, 3);
    assert.equal(h.sink.heartbeats.length, 3);
    assert.equal(h.sink.books.length, 6);
  });
  void it("a book needing resync is refreshed at the next second, not the next minute", async () => {
    const h = setup(KICK - 3_600_000);
    const id = h.ids[0];
    h.setBooks({ [id]: { bid: "0.40", ask: "0.42", hash: "a" } });
    let poked = false;
    const r = await runFeed(h.feed, {
      now: h.now,
      sleep: (ms) => {
        h.tick(ms);
        if (!poked) {
          poked = true;
          h.feed.onEvent({
            type: "level",
            contractId: id,
            side: "bid",
            price: 0.41,
            native: "0.41",
            sizeContracts: 1,
            venueTs: h.now(),
            receivedAt: h.now(),
            expectBestBid: 0.39,
            expectBestAsk: null,
          });
        }
        return Promise.resolve();
      },
      durationMs: 3_000,
      window: () => ({ from: KICK - 1, to: KICK + 1 }),
    });
    assert.equal(r.resyncs, 1);
    assert.equal(h.feed.f.books.get(id)?.resync, null);
  });
  void it("runs the after-discovery hook with the contracts; a hook failure never stops the feed", async () => {
    const h = setup(KICK - 3_600_000);
    const seen: number[] = [];
    const errors: unknown[] = [];
    const r = await runFeed(h.feed, {
      now: h.now,
      sleep: (ms) => {
        h.tick(ms);
        return Promise.resolve();
      },
      durationMs: 2_000,
      window: () => ({ from: KICK - 1, to: KICK + 1 }),
      afterDiscover: (x) => {
        seen.push(x.contracts.length);
        return Promise.reject(new Error("spec store down"));
      },
      onHookError: (e) => errors.push(e),
    });
    assert.deepEqual([seen, errors.length, r.discoveries], [[6], 1, 1]);
  });
});

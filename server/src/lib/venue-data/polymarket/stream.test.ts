import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { StreamNotice, VenueEvent } from "../adapter.ts";
import { polymarketStream } from "./stream.ts";
import { harness } from "./stream-fake.ts";

const BOOK = JSON.stringify({
  event_type: "book",
  asset_id: "a",
  market: "m",
  bids: [],
  asks: [],
  timestamp: "1000",
  hash: "h",
});

void describe("polymarketStream (Task 012) — subscribe, heartbeat, events", () => {
  void it("subscribes to the tokens with custom features, pings every 10 s, emits events", () => {
    const h = harness();
    const events: VenueEvent[] = [];
    const notices: StreamNotice[] = [];
    polymarketStream(
      h.deps,
      ["a", "b"],
      (e) => events.push(e),
      (n) => notices.push(n),
    );
    const s = h.sockets[0];
    s.onopen?.();
    assert.deepEqual(JSON.parse(s.sent[0]), {
      assets_ids: ["a", "b"],
      type: "market",
      custom_feature_enabled: true,
    });
    h.advance(10_000);
    assert.equal(s.sent[1], "PING");
    s.onmessage?.(BOOK);
    assert.equal(events.length, 1);
    assert.deepEqual(notices[0], { type: "connected", at: 0 });
  });
});

void describe("polymarketStream — reconnects", () => {
  void it("on a drop: notice, then reconnect with growing, capped backoff; resubscribe", () => {
    const h = harness();
    const notices: StreamNotice[] = [];
    polymarketStream(
      h.deps,
      ["a"],
      () => undefined,
      (n) => notices.push(n),
    );
    h.sockets[0].onopen?.();
    h.sockets[0].onclose?.("server went away");
    assert.deepEqual(notices[1], { type: "disconnected", at: 0, reason: "server went away" });
    h.advance(999);
    assert.equal(h.sockets.length, 1);
    h.advance(1);
    assert.equal(h.sockets.length, 2);
    h.sockets[1].onclose?.("again");
    h.advance(2000);
    assert.equal(h.sockets.length, 3);
    h.sockets[2].onopen?.();
    assert.deepEqual((JSON.parse(h.sockets[2].sent[0]) as { assets_ids: string[] }).assets_ids, [
      "a",
    ]);
  });
  void it("silence for 30 s closes the socket (half-open connection) and reconnects", () => {
    const h = harness();
    polymarketStream(
      h.deps,
      ["a"],
      () => undefined,
      () => undefined,
    );
    h.sockets[0].onopen?.();
    h.advance(30_001);
    assert.equal(h.sockets[0].closed, true);
  });
  void it("close() stops for good: no reconnect afterwards", () => {
    const h = harness();
    const handle = polymarketStream(
      h.deps,
      ["a"],
      () => undefined,
      () => undefined,
    );
    h.sockets[0].onopen?.();
    handle.close();
    h.advance(120_000);
    assert.equal(h.sockets.length, 1);
  });
  void it("a malformed frame is a notice, not an event", () => {
    const h = harness();
    const notices: StreamNotice[] = [];
    polymarketStream(
      h.deps,
      ["a"],
      () => undefined,
      (n) => notices.push(n),
    );
    h.sockets[0].onmessage?.("{bad");
    assert.deepEqual(notices, [{ type: "malformed", at: 0, detail: "not_json" }]);
  });
});

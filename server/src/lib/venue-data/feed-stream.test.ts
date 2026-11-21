import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { KICK, setup } from "./feed-fake.ts";

async function ready() {
  const h = setup(KICK - 3_600_000);
  await h.feed.discover({ from: KICK - 1, to: KICK + 1 });
  const id = h.ids[0];
  h.setBooks({ [id]: { bid: "0.40", ask: "0.42", hash: "a" } });
  await h.feed.refresh([id]);
  return { h, id };
}
const level = (id: string, at: number, price: string, eb: number | null) => ({
  type: "level" as const,
  contractId: id,
  side: "bid" as const,
  price: Number(price),
  native: price,
  sizeContracts: 4,
  venueTs: at,
  receivedAt: at,
  expectBestBid: eb,
  expectBestAsk: null,
});

void describe("VenueFeed — stream events (Task 012)", () => {
  void it("a level that moves the top is a top row with both times", async () => {
    const { h, id } = await ready();
    h.feed.onEvent(level(id, h.now() + 5, "0.41", 0.41));
    await h.feed.flush();
    assert.deepEqual(h.sink.tops.at(-1)?.top.bestBid, 0.41);
  });
  void it("a mismatching echo: resync incident, listed for refresh; the refresh book is stored", async () => {
    const { h, id } = await ready();
    h.feed.onEvent(level(id, h.now() + 5, "0.41", 0.39));
    assert.deepEqual(h.feed.needsResync().includes(id), true);
    h.tick(10);
    await h.feed.refresh(h.feed.needsResync().filter((x) => x === id));
    await h.feed.flush();
    assert.deepEqual(
      h.sink.incidents.map((i) => [i.kind, i.detail]),
      [["resync", "best_mismatch"]],
    );
    assert.equal(h.sink.books.length, 2);
  });
  void it("trades are rows; a settlement is a status row", async () => {
    const { h, id } = await ready();
    const at = h.now() + 7;
    h.feed.onEvent({
      type: "trade",
      contractId: id,
      price: 0.41,
      native: "0.41",
      sizeContracts: 2,
      venueTs: at,
      receivedAt: at + 1,
    });
    h.feed.onEvent({
      type: "settled",
      contractId: id,
      result: "yes",
      venueTs: at,
      receivedAt: at + 2,
    });
    await h.feed.flush();
    assert.equal(h.sink.trades.length, 1);
    assert.equal(h.sink.trades[0].receivedAt, at + 1);
    assert.deepEqual(h.sink.statusRows.at(-1), {
      contractId: id,
      status: "settled",
      result: "yes",
      at: at + 2,
    });
  });
});

void describe("VenueFeed — connection and staleness", () => {
  void it("a disconnect puts every book in resync, and the heartbeat reports them stale once", async () => {
    const { h } = await ready();
    h.feed.onNotice({ type: "connected", at: h.now() });
    h.feed.onNotice({ type: "disconnected", at: h.now(), reason: "server went away" });
    await h.feed.heartbeat();
    await h.feed.heartbeat();
    await h.feed.flush();
    const hb = h.sink.heartbeats.at(-1);
    assert.ok(hb);
    assert.equal(hb.connected, false);
    assert.equal(hb.fresh, 0);
    assert.equal(hb.staleContractIds.length, 6);
    assert.equal(h.sink.incidents.filter((i) => i.kind === "stale").length, 6);
    assert.deepEqual(
      h.sink.incidents.slice(0, 2).map((i) => i.kind),
      ["connected", "disconnected"],
    );
  });
  void it("a confirmed book is fresh until the threshold passes", async () => {
    const { h, id } = await ready();
    await h.feed.heartbeat();
    assert.equal(h.sink.heartbeats.at(-1)?.staleContractIds.includes(id), false);
    h.tick(120_001);
    await h.feed.heartbeat();
    assert.equal(h.sink.heartbeats.at(-1)?.staleContractIds.includes(id), true);
  });
});

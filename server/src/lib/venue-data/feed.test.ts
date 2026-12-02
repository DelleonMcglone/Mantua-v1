import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { KICK, setup } from "./feed-fake.ts";

void describe("VenueFeed.discover (Task 012)", () => {
  void it("stores contracts, their status and mappings; follows contracts whose game matched", async () => {
    const h = setup(KICK - 86_400_000);
    const r = await h.feed.discover({ from: KICK - 1, to: KICK + 1 });
    await h.feed.flush();
    assert.equal(h.sink.contractRows.length, 6);
    assert.equal(h.sink.statusRows.length, 6);
    assert.equal(h.sink.mappingRows.length, 6);
    assert.deepEqual([r.followed.length, r.mapped, r.review], [6, 0, 6]);
  });
  void it("a contract whose game is not on the schedule is mapped to review and not followed", async () => {
    const h = setup(KICK);
    h.sink.schedule.length = 0;
    const r = await h.feed.discover({ from: KICK - 1, to: KICK + 1 });
    assert.equal(r.followed.length, 0);
    assert.equal(r.review, 6);
  });
  void it("status is appended only when it changes", async () => {
    const h = setup(KICK);
    await h.feed.discover({ from: KICK - 1, to: KICK + 1 });
    await h.feed.discover({ from: KICK - 1, to: KICK + 1 });
    await h.feed.flush();
    assert.equal(h.sink.statusRows.length, 6);
  });
});

void describe("VenueFeed.refresh — snapshot storage policy", () => {
  void it("first book stored; same hash within 5 min not; changed hash after 5 min stored", async () => {
    const h = setup(KICK - 3_600_000);
    await h.feed.discover({ from: KICK - 1, to: KICK + 1 });
    const id = h.ids[0];
    h.setBooks({ [id]: { bid: "0.40", ask: "0.42", hash: "a" } });
    await h.feed.refresh([id]);
    h.tick(60_000);
    await h.feed.refresh([id]);
    h.setBooks({ [id]: { bid: "0.41", ask: "0.42", hash: "b" } });
    h.tick(60_000);
    await h.feed.refresh([id]);
    h.tick(300_000);
    h.setBooks({ [id]: { bid: "0.41", ask: "0.43", hash: "c" } });
    await h.feed.refresh([id]);
    await h.feed.flush();
    assert.deepEqual(
      h.sink.books.map((b) => b.s.hash),
      ["a", "c"],
    );
    assert.deepEqual(
      h.sink.tops.map((t) => [t.top.bestBid, t.top.bestAsk]),
      [
        [0.4, 0.42],
        [0.41, 0.42],
        [0.41, 0.43],
      ],
    );
  });
});

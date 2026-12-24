import { test } from "node:test";
import assert from "node:assert/strict";
import { readFeed } from "./feed.ts";
import { C, T0 } from "./test-kit.ts";

const fill = (n: number, over: object = {}) => ({
  seq: n,
  type: "fill",
  fill: {
    fillId: `f${String(n)}`,
    venueOrderId: `o${String(n)}`,
    clientOrderId: `k${String(n)}`,
    contractId: C,
    side: "buy",
    qty: 5n,
    priceMicro: 420_000n,
    feeMicro: 60_000n,
    liquidity: "taker",
    at: T0,
    ...over,
  },
});
const ack = (n: number, venueOrderId = `o${String(n)}`) => ({
  seq: n,
  type: "ack",
  venueOrderId,
  clientOrderId: "k",
  at: T0,
});
const ids = (r: ReturnType<typeof readFeed>): string[] => r.fills.map((f) => f.fillId);

void test("good records are taken in order, repeats are counted, and the position moves to the last one", () => {
  const r = readFeed(
    [ack(1), ack(2, "o1"), fill(3), { ...fill(3), seq: 4 }, fill(5)],
    0,
    0,
    new Set(["f5"]),
  );
  assert.deepEqual([ids(r), r.repeats, r.unreadable, r.cursor, r.readTo], [["f3"], 3, [], 5, 5]);
  assert.ok(Object.isFrozen(r.fills[0]));
});

void test("each field of a fill malformed: the record is reported, the ones after it are taken, the position stays before it", () => {
  for (const field of Object.keys(fill(1).fill)) {
    const r = readFeed([fill(1), fill(2, { [field]: Number.NaN }), fill(3)], 0, 0, new Set());
    assert.deepEqual(
      [ids(r), r.unreadable.length, r.cursor, r.readTo],
      [["f1", "f3"], 1, 1, 3],
      field,
    );
    assert.equal(r.unreadable[0]?.key, field === "clientOrderId" ? null : "k2", field);
  }
  const thrower = {
    seq: 2,
    get type(): string {
      throw new Error("no");
    },
  };
  for (const bad of [
    null,
    1,
    {},
    { seq: 2, type: "fill" },
    { seq: 2, type: "fill", fill: null },
    { seq: 2, type: "gone" },
    { seq: 2, type: "ack" },
    { ...fill(2), seq: Number.NaN },
    { ...fill(2), seq: 1.5 },
    thrower,
  ]) {
    const r = readFeed([fill(1), bad, fill(3)], 0, 0, new Set());
    assert.deepEqual([ids(r), r.unreadable.length, r.cursor], [["f1", "f3"], 1, 1]);
  }
});

void test("a record that becomes readable is taken then, once; the ones taken before it are not taken again nor called repeats", () => {
  const known = new Set<string>();
  const read = (events: unknown[], cursor: number, readTo: number) => {
    const r = readFeed(events, cursor, readTo, known);
    for (const f of r.fills) known.add(f.fillId);
    return r;
  };
  const a = read([fill(1), fill(2, { at: Number.NaN }), fill(3), ack(4)], 0, 0);
  assert.deepEqual([ids(a), a.cursor, a.readTo], [["f1", "f3"], 1, 4]);
  const again = read([fill(2, { at: Number.NaN }), fill(3), ack(4)], a.cursor, a.readTo);
  assert.deepEqual([ids(again), again.repeats, again.unreadable.length], [[], 0, 1]);
  const b = read([fill(2), fill(3), ack(4), fill(5)], again.cursor, again.readTo);
  assert.deepEqual([ids(b), b.repeats, b.unreadable, b.cursor], [["f2", "f5"], 0, [], 5]);
  // Delivered again under a new place in the feed, it is known by its fill id.
  const c = read([{ ...fill(2), seq: 6 }], b.cursor, b.readTo);
  assert.deepEqual([ids(c), c.repeats, c.cursor], [[], 1, 6]);
});

void test("R4: records out of order are taken by their place, and the position stays before one that cannot be read", () => {
  const bad = (n: number) => fill(n, { at: Number.NaN });
  for (const events of [
    [fill(5), bad(3)],
    [bad(3), fill(5)],
    [fill(5), bad(3), fill(1), fill(2)],
    [bad(4), fill(5), fill(2), bad(3)],
  ]) {
    const known = new Set<string>();
    const a = readFeed(events, 0, 0, known);
    const good = events.filter((e) => !Number.isNaN(e.fill.at)).map((e) => e.seq);
    good.sort((x, y) => x - y);
    assert.deepEqual(
      ids(a),
      good.map((n) => `f${String(n)}`),
    );
    assert.equal(a.cursor, good.filter((n) => n < 3).at(-1) ?? 0);
    for (const f of a.fills) known.add(f.fillId);
    // What the venue returns after that position, now readable: each record once in all.
    const rest = events.map((e) => fill(e.seq)).filter((e) => e.seq > a.cursor);
    const b = readFeed(rest, a.cursor, a.readTo, known);
    assert.equal(a.fills.length + b.fills.length, events.length);
    assert.deepEqual([b.repeats, b.cursor], [0, 5]);
  }
  // One with no place among records out of order can lie anywhere: the position does not move.
  const none = { ...fill(2), seq: Number.NaN };
  assert.equal(readFeed([fill(5), none, fill(3)], 1, 1, new Set()).cursor, 1);
  assert.equal(readFeed([fill(5), fill(3), none], 1, 1, new Set()).cursor, 1);
  assert.equal(readFeed([fill(3), fill(5), none], 1, 1, new Set()).cursor, 5);
});

void test("an acknowledgement delivered twice is a repeat once, not again on every read that starts before it", () => {
  const events = [fill(1, { at: Number.NaN }), ack(2, "o"), ack(3, "o")];
  const a = readFeed(events, 0, 0, new Set());
  assert.deepEqual([a.repeats, a.cursor, a.readTo], [1, 0, 3]);
  assert.equal(readFeed(events, a.cursor, a.readTo, new Set()).repeats, 0);
  assert.equal(readFeed([...events, ack(4, "o")], a.cursor, a.readTo, new Set()).repeats, 1);
});

void test("two records without a place: the position stays before the first of them", () => {
  const none = { ...fill(9), seq: undefined };
  const r = readFeed([fill(1), none, fill(3), none], 0, 0, new Set());
  assert.deepEqual([ids(r), r.unreadable.length, r.cursor, r.readTo], [["f1", "f3"], 2, 1, 3]);
});

void test("a stated gap: a record without a place that arrives late but looks in order is passed over", () => {
  // It belonged between 1 and 3. Nothing in the read shows that, so the position moves to 3; the
  // record is reported on this read and, once it can be read, is not delivered again.
  const r = readFeed([fill(1), fill(3), { ...fill(2), seq: undefined }], 0, 0, new Set());
  assert.deepEqual([ids(r), r.unreadable.length, r.cursor], [["f1", "f3"], 1, 3]);
});

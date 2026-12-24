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

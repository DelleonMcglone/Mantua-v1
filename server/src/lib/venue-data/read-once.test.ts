import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readOnce, venueMeasure } from "./read-once.ts";

void describe("one read per key, shared in flight", () => {
  void it("parallel callers share one read; a failed read is tried again", async () => {
    const cache = new Map<string, Promise<number>>();
    let calls = 0;
    const ok = () => {
      calls += 1;
      return Promise.resolve(calls);
    };
    assert.deepEqual(
      await Promise.all([readOnce(cache, "a", ok), readOnce(cache, "a", ok)]),
      [1, 1],
    );
    assert.equal(calls, 1);
    await assert.rejects(
      readOnce(cache, "b", () => Promise.reject(new Error("timeout"))),
      /timeout/,
    );
    assert.equal(await readOnce(cache, "b", ok), 2);
  });
  void it("clears the cache past its size", async () => {
    const cache = new Map<string, Promise<string>>();
    for (const k of ["a", "b", "c"]) await readOnce(cache, k, () => Promise.resolve(k), 1);
    assert.ok(cache.size <= 2);
  });
});

void describe("a venue-wide measure over a week", () => {
  const MIN = 60_000;
  const NOW = Date.parse("2026-12-25T18:00:00Z");
  /** Each read answers with the as_of it was made for. */
  const setup = () => {
    const m = venueMeasure<number>(MIN, 5 * MIN);
    let reads = 0;
    return {
      forget: m.forget,
      reads: () => reads,
      at: (asOf: number, now = asOf, venue = "v") =>
        m.at(
          venue,
          asOf,
          () => {
            reads += 1;
            return Promise.resolve(asOf);
          },
          now,
        ),
    };
  };

  void it("asked about now, one measured up to five minutes before answers; an older one does not", async () => {
    const m = setup();
    assert.equal(await m.at(NOW), NOW);
    assert.equal(await m.at(NOW + 61_000), NOW);
    assert.equal(await m.at(NOW + 5 * MIN), NOW);
    assert.equal(m.reads(), 1);
    // its age counts from when it was measured, not from when it was last used
    assert.equal(await m.at(NOW + 6 * MIN), NOW + 6 * MIN);
    assert.equal(m.reads(), 2);
    assert.equal(await m.at(NOW + 6 * MIN, NOW + 6 * MIN, "other"), NOW + 6 * MIN);
    assert.equal(m.reads(), 3);
  });
  void it("none older answers, not even one kept for the same minute", async () => {
    const m = setup();
    await m.at(NOW);
    assert.equal(await m.at(NOW + 5 * MIN), NOW);
    assert.equal(await m.at(NOW + 5 * MIN + 59_000), NOW + 5 * MIN + 59_000);
  });
  void it("a past as_of is measured for its own minute, and never answers for now", async () => {
    const m = setup();
    await m.at(NOW);
    assert.equal(await m.at(NOW + MIN, NOW + 60 * MIN), NOW + MIN);
    assert.equal(await m.at(NOW + 2 * MIN, NOW + 60 * MIN), NOW + 2 * MIN);
    const past = setup();
    await past.at(NOW, NOW + 60 * MIN);
    assert.equal(await past.at(NOW + MIN), NOW + MIN);
  });
  void it("never one measured in a later minute than as_of", async () => {
    const m = setup();
    await m.at(NOW + MIN);
    assert.equal(await m.at(NOW), NOW);
    // and the later one still answers for the times after it
    assert.equal(await m.at(NOW + 2 * MIN), NOW + MIN);
  });
  void it("a long run at one as_of keeps one measure after that time has passed", async () => {
    const m = setup();
    await m.at(NOW);
    assert.equal(await m.at(NOW + 3 * MIN), NOW);
    assert.equal(await m.at(NOW + 3 * MIN, NOW + 30 * MIN), NOW);
    assert.equal(m.reads(), 1);
  });
  void it("a failed measure is not reused, and forget drops every one", async () => {
    const m = venueMeasure<number>(MIN, 5 * MIN);
    await assert.rejects(m.at("v", NOW, () => Promise.reject(new Error("timeout")), NOW));
    assert.equal(await m.at("v", NOW + MIN, () => Promise.resolve(2), NOW + MIN), 2);
    m.forget();
    assert.equal(await m.at("v", NOW + MIN, () => Promise.resolve(3), NOW + MIN), 3);
  });
});

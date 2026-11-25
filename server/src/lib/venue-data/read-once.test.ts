import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readOnce } from "./read-once.ts";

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

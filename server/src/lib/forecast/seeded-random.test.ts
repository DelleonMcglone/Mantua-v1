import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "./seeded-random.ts";

void describe("seededRandom (exact 32-bit generator)", () => {
  void it("is uniform and does not cycle: 200,000 draws, every decile within 2% of 20,000, nearly all distinct", () => {
    const r = seededRandom(20261105);
    const bins = Array.from({ length: 10 }, () => 0);
    const seen = new Set<number>();
    for (let i = 0; i < 200_000; i += 1) {
      const x = r();
      assert.ok(x >= 0 && x < 1);
      bins[Math.min(9, Math.floor(x * 10))] += 1;
      seen.add(x);
    }
    for (const b of bins) assert.ok(Math.abs(b - 20_000) < 400, String(bins));
    assert.ok(seen.size > 199_000, String(seen.size));
  });
  void it("is deterministic for a seed and differs across seeds; first values pinned", () => {
    const a = seededRandom(1);
    const b = seededRandom(1);
    const first = [a(), a(), a()];
    assert.deepEqual(first, [b(), b(), b()]);
    assert.deepEqual(
      first.slice(0, 2).map((x) => Number(x.toFixed(10))),
      [0.6270739406, 0.0027357212],
    );
    assert.notEqual(seededRandom(2)(), first[0]);
  });
});

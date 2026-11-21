import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import { synthP } from "../synthesis/combine.ts";
import type { Weights } from "../synthesis/types.ts";
import { probInterval } from "./weight-bootstrap.ts";

/** Task 008's interval code as it was before Task 015, kept here only as the reference. */
function before(samples: readonly Weights[], market: number, terms: Record<string, number>) {
  const s = samples.map((w) => synthP(w, market, terms)).sort((a, b) => a - b);
  const q = (x: number) => {
    const pos = (s.length - 1) * x;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return (s[lo] ?? NaN) + ((s[hi] ?? NaN) - (s[lo] ?? NaN)) * (pos - lo);
  };
  return [q(0.025), q(0.975)];
}

void describe("Task 008 rerun through the module, estimation only (Task 015)", () => {
  void it("matches the old 95% interval to 1e-12 on 200 seeded cases", () => {
    const r = seededRandom(77);
    for (let c = 0; c < 200; c++) {
      const n = 20 + Math.floor(r() * 400);
      const samples: Weights[] = Array.from({ length: n }, () => ({
        a: (r() - 0.5) * 0.2,
        b: 0.8 + r() * 0.4,
        w: { elo: r() * 0.5, qb: r() * 0.3 },
      }));
      const market = 0.05 + r() * 0.9;
      const terms = { elo: (r() - 0.5) * 2, qb: (r() - 0.5) * 2 };
      const [a, b] = [probInterval(samples, market, terms), before(samples, market, terms)];
      assert.ok(a && Math.abs(a[0] - (b[0] ?? 0)) < 1e-12 && Math.abs(a[1] - (b[1] ?? 0)) < 1e-12);
    }
  });
  void it("no samples: no interval, as before", () => {
    assert.equal(probInterval([], 0.6, {}), null);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adjust, bonferroni, holm } from "./fwer.ts";
import { benjaminiHochberg } from "./fdr.ts";

void describe("Holm and Bonferroni (Track B3)", () => {
  void it("matches a hand-worked Holm example", () => {
    // sorted 0.005, 0.01, 0.03, 0.04 → 4·0.005, 3·0.01, 2·0.03, 1·0.04 = 0.02, 0.03, 0.06, 0.04 → running max
    assert.deepEqual(holm([0.01, 0.04, 0.03, 0.005]), [0.03, 0.06, 0.06, 0.02]);
  });

  void it("caps at 1 and handles an empty family", () => {
    assert.deepEqual(holm([0.9, 0.95]), [1, 1]);
    assert.deepEqual(holm([]), []);
    assert.deepEqual(bonferroni([0.3, 0.6]), [0.6, 1]);
  });

  void it("orders the corrections: BH ≤ Holm ≤ Bonferroni for every test", () => {
    const ps = [0.001, 0.008, 0.012, 0.03, 0.04, 0.2, 0.5];
    const [b, h, f] = [benjaminiHochberg(ps), holm(ps), bonferroni(ps)];
    ps.forEach((_, i) => {
      assert.ok(b[i] <= h[i] + 1e-12, `BH ${String(b[i])} > Holm ${String(h[i])}`);
      assert.ok(h[i] <= f[i] + 1e-12, `Holm ${String(h[i])} > Bonferroni ${String(f[i])}`);
    });
  });

  void it("controls the family-wise error on synthetic nulls", () => {
    // 2,000 families of 10 independent true nulls: P(any Holm rejection at 5%) ≤ 5%.
    let a = 12345 >>> 0;
    const rnd = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    let families = 0;
    for (let f = 0; f < 2000; f += 1) {
      const ps = Array.from({ length: 10 }, rnd);
      if (holm(ps).some((q) => q <= 0.05)) families += 1;
    }
    assert.ok(families / 2000 <= 0.06, `family-wise error ${String(families / 2000)}`);
    assert.ok(families / 2000 >= 0.03, "the check has power to see the 5% rate");
  });

  void it("applies the registered correction", () => {
    const ps = [0.01, 0.04];
    assert.deepEqual(adjust(ps, "holm"), holm(ps));
    assert.deepEqual(adjust(ps, "bonferroni"), bonferroni(ps));
    assert.deepEqual(adjust(ps, "bh"), benjaminiHochberg(ps));
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bootstrapMeanCi } from "./bootstrap.ts";
import { seededRandom } from "./random.ts";
import {
  clusterBootstrapMeanCi,
  clusteredDesignEffect,
  groupIndexes,
} from "./cluster-bootstrap.ts";
import { requiredNClustered } from "../evidence/power-cluster.ts";
import { requiredN } from "../evidence/power.ts";

/** Standard normal from the seeded generator (Box–Muller). */
function normals(seed: number, n: number): number[] {
  const r = seededRandom(seed);
  return Array.from({ length: n }, () => {
    const u = Math.max(r(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  });
}

/** 18 weeks × 16 games: a shared weekly shock of size `shock` plus noise. */
function season(shock: number, seed = 7) {
  const weekly = normals(seed, 18);
  const noise = normals(seed + 1, 18 * 16);
  const xs: number[] = [];
  const week: string[] = [];
  for (let w = 0; w < 18; w += 1) {
    for (let g = 0; g < 16; g += 1) {
      xs.push(shock * weekly[w] + noise[w * 16 + g]);
      week.push(`w${String(w)}`);
    }
  }
  return { xs, week };
}

void describe("clustered bootstrap and design effect (Track B4)", () => {
  void it("groups indexes by cluster in first-seen order", () => {
    assert.deepEqual(groupIndexes(["b", "a", "b", "c"]), [[0, 2], [1], [3]]);
  });

  void it("finds no inflation when games are independent", () => {
    const { xs, week } = season(0);
    const d = clusteredDesignEffect(xs, week);
    assert.ok(d && d.deff > 0.4 && d.deff < 2.2, `deff ${String(d?.deff)}`);
  });

  void it("finds large inflation when a weekly shock dominates, and widens the interval", () => {
    const { xs, week } = season(2);
    const d = clusteredDesignEffect(xs, week);
    // Intraclass correlation 4/5 with 16 a week: deff ≈ 1 + 15·0.8 = 13.
    assert.ok(d && d.deff > 5, `deff ${String(d?.deff)}`);
    assert.ok(d.effectiveN < 288 / 5);
    const flat = bootstrapMeanCi(xs);
    const clus = clusterBootstrapMeanCi(xs, week);
    assert.ok(flat && clus);
    assert.equal(clus.mean, flat.mean);
    assert.ok(clus.hi - clus.lo > 2 * (flat.hi - flat.lo), "clustered interval is much wider");
  });

  void it("is deterministic for a seed", () => {
    const { xs, week } = season(1);
    assert.deepEqual(clusterBootstrapMeanCi(xs, week), clusterBootstrapMeanCi(xs, week));
  });

  void it("refuses mismatched inputs and single clusters", () => {
    assert.throws(() => clusterBootstrapMeanCi([1, 2], ["a"]));
    assert.equal(clusteredDesignEffect([1, 2, 3], ["a", "a", "a"]), null);
  });

  void it("grows a sample-size target by the design effect, never shrinks it", () => {
    const base = { sigma: 0.45, alpha: 0.01, power: 0.8, sides: 1 as const, delta: 0.05 };
    assert.equal(requiredN(base), 813);
    const t = requiredNClustered({ ...base, deff: 2, meanClusterSize: 16 });
    assert.deepEqual(t, { independentN: 813, deff: 2, n: 1626, clusters: 102 });
    assert.equal(requiredNClustered({ ...base, deff: 0.5, meanClusterSize: 16 }).n, 813);
  });
});

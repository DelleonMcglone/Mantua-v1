import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clusteredTargets, clvDesignEffect, medianOf } from "./power-clustered.ts";

void describe("clustered power targets", () => {
  void it("reproduces the registered targets when clustering costs nothing", () => {
    const t = clusteredTargets({
      sigmaGain: 0.0748,
      sigmaPaired: 0.2079,
      deffGain: [0.8, 1],
      deffPaired: [1],
      deffClv: [],
      meanWeekSize: 15,
    });
    // σ is rounded to four places in the plan, so allow one game either way.
    assert.ok(Math.abs((t[0].clustered?.n ?? 0) - 1385) <= 1, String(t[0].clustered?.n));
    assert.ok(Math.abs((t[1].clustered?.n ?? 0) - 849) <= 1, String(t[1].clustered?.n));
    assert.equal(t[2].scaled, 300);
  });

  void it("grows each target by the median design effect", () => {
    const t = clusteredTargets({
      sigmaGain: 0.0748,
      sigmaPaired: 0.2079,
      deffGain: [1.5, 2, 3],
      deffPaired: [1.2],
      deffClv: [1.4, 1.6],
      meanWeekSize: 15,
    });
    assert.equal(t[0].medianDeff, 2);
    assert.equal(t[0].maxDeff, 3);
    assert.equal(t[0].clustered?.n, 2 * (t[0].clustered?.independentN ?? 0));
    assert.ok(Math.abs((t[1].clustered?.n ?? 0) - 1.2 * 849) <= 2, String(t[1].clustered?.n));
    assert.equal(t[2].scaled, 450);
  });

  void it("finds the closing-line slope wider when whole weeks move together", () => {
    const rows = [];
    const weeks: string[] = [];
    let a = 99 >>> 0;
    const rnd = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    for (let w = 0; w < 30; w += 1) {
      const shockD = (rnd() - 0.5) * 0.2;
      const shockM = (rnd() - 0.5) * 0.2;
      for (let g = 0; g < 14; g += 1) {
        const d = shockD + (rnd() - 0.5) * 0.02;
        rows.push({ pModel: 0.5 + d, pDecision: 0.5, pClose: 0.5 + shockM + (rnd() - 0.5) * 0.02 });
        weeks.push(`w${String(w)}`);
      }
    }
    const d = clvDesignEffect(rows, weeks);
    assert.ok(d && d.deff > 3, `deff ${String(d?.deff)}`);
    assert.equal(medianOf([]), null);
  });
});

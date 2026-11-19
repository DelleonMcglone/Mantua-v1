import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { minDetectable, normalQuantile, requiredN } from "./power.ts";
import { americanToDecimal, simulateBets } from "./economic.ts";
import { evidenceVerdict } from "./verdict.ts";

const close = (a: number, b: number, eps: number) => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};

void describe("power analysis (Task 007)", () => {
  void it("normal quantiles, hand-checked", () => {
    close(normalQuantile(0.975), 1.959964, 1e-5);
    close(normalQuantile(0.8), 0.841621, 1e-5);
    close(normalQuantile(0.05), -1.644854, 1e-5);
  });
  void it("n = ((z_α + z_power) σ / δ)²: σ 1, δ 0.28016 at α 0.05 two-sided and 80% power needs 100 games", () => {
    assert.equal(requiredN({ sigma: 1, delta: 0.28016, alpha: 0.05, power: 0.8, sides: 2 }), 100);
    assert.equal(
      requiredN({ sigma: 1, delta: 0.28016 * 2, alpha: 0.05, power: 0.8, sides: 2 }),
      25,
    );
    close(minDetectable({ sigma: 1, n: 100, alpha: 0.05, power: 0.8, sides: 2 }), 0.28016, 1e-4);
  });
});

void describe("economic check (illustrative)", () => {
  void it("American odds to decimal", () => {
    assert.equal(americanToDecimal(150), 2.5);
    assert.equal(americanToDecimal(-200), 1.5);
  });
  void it("bets the side whose expected value after fees beats the threshold, flat stakes, profit per bet", () => {
    const r = simulateBets(
      [
        { gameId: "a", pModel: 0.6, homeOdds: 120, awayOdds: -140, y: 1 }, // home EV 0.6·1.2 − 0.4 = 0.32: bet, wins 1.2
        { gameId: "b", pModel: 0.5, homeOdds: -110, awayOdds: -110, y: 0 }, // EV −0.045 both sides: no bet
        { gameId: "c", pModel: 0.2, homeOdds: -300, awayOdds: 250, y: 1 }, // away EV 0.8·2.5 − 0.2 = 1.8: bet, loses 1
      ],
      { threshold: 0.03, feeOnWinnings: 0, seed: 1, resamples: 200 },
    );
    assert.equal(r.bets, 2);
    close(r.profit, 0.2, 1e-12);
    close(r.roi ?? Number.NaN, 0.1, 1e-12);
  });
  void it("a fee on winnings lowers each bet's value and payout", () => {
    const r = simulateBets([{ gameId: "a", pModel: 0.6, homeOdds: 120, awayOdds: -140, y: 1 }], {
      threshold: 0.03,
      feeOnWinnings: 0.1,
      seed: 1,
      resamples: 50,
    });
    close(r.profit, 1.08, 1e-12);
  });
});

void describe("evidence verdicts, from the pre-registered rules", () => {
  const base = {
    n: 900,
    minN: 200,
    encompassingQ: 0.5,
    gainQ: 0.5,
    gainMean: 0.001,
    pairedQ: 0.5,
    pairedMean: 0.001,
  };
  void it("insufficient data below the minimum", () => {
    assert.equal(evidenceVerdict({ ...base, n: 150 }), "insufficient data");
  });
  void it("adds information only when both the encompassing coefficient and the combination gain survive FDR", () => {
    assert.equal(
      evidenceVerdict({ ...base, encompassingQ: 0.01, gainQ: 0.02, gainMean: -0.002 }),
      "adds information beyond market",
    );
    assert.equal(
      evidenceVerdict({ ...base, encompassingQ: 0.01, gainQ: 0.2, gainMean: -0.002 }),
      "no measurable information",
    );
  });
  void it("market is more reliable when the model's own losses are significantly worse; else no measurable information", () => {
    assert.equal(
      evidenceVerdict({ ...base, pairedQ: 0.001, pairedMean: 0.01 }),
      "market is more reliable",
    );
    assert.equal(
      evidenceVerdict({ ...base, pairedQ: 0.001, pairedMean: -0.01 }),
      "no measurable information",
    );
  });
});

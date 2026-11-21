import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import { OWNER_SPEC_CONFIRMATIONS } from "../contract-spec/confirmations.ts";
import { input } from "../contract-spec/extract-fake.ts";
import { outcomeProbs, payoutProbability } from "../contract-spec/payout.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import { evAtFill } from "../ev/formula.ts";
import { evUncertainty } from "./ev-uncertainty.ts";
import { percentileInterval } from "./summarize.ts";

const ONLY_ESTIMATION = new Set(["model", "input", "price", "contract"] as const);

/** Task 014's interval code as it was before Task 015 (EV at the ends of 008's 95% interval), kept only as the reference. */
function before(spec: ReturnType<typeof extractPolymarketSpec>, samples: number[], price: number) {
  const [lo, hi] = percentileInterval(samples, 0.95) ?? [NaN, NaN];
  const pay = (p: number) => {
    const r = payoutProbability(spec, outcomeProbs(p, "REG"));
    if (!r.supported) throw new Error("unsupported");
    return r;
  };
  const at = (p: number) =>
    evAtFill(
      {
        payoutProbability: pay(p).expectedPayout,
        pVoid: pay(p).pVoid,
        voidRefund: pay(p).pVoid > 0 ? "cost" : null,
      },
      { averagePrice: price, filledContracts: 1 },
    ).perContract;
  const ends = [at(lo), at(hi)];
  return [Math.min(...ends), Math.max(...ends)];
}

void describe("Task 014 rerun through the module, estimation only (Task 015)", () => {
  void it("matches the old EV interval within the four-decimal rounding (≤ 0.0002), YES on either team", () => {
    const r = seededRandom(14);
    let worst = 0;
    for (const label of ["Bills", "Dolphins"]) {
      const spec = extractPolymarketSpec(
        input("moneyline", label, { confirmations: OWNER_SPEC_CONFIRMATIONS }),
      );
      for (let c = 0; c < 60; c++) {
        const centre = 0.15 + r() * 0.7;
        const samples = Array.from({ length: 200 + Math.floor(r() * 300) }, () =>
          Math.min(Math.max(centre + (r() - 0.5) * 0.2, 0.01), 0.99),
        );
        const price = 0.1 + r() * 0.8;
        const u = evUncertainty({
          spec,
          seasonType: "REG",
          pHome: centre,
          averagePrice: price,
          probability: { kind: "signal", samples, ageHours: 0 },
          price: { risk: null, filled: 1, size: 1 },
          draws: samples.length,
          disabled: ONLY_ESTIMATION,
        });
        const old = before(spec, samples, price);
        assert.ok(u);
        const iv = u.ev.intervals["95"];
        worst = Math.max(worst, Math.abs(iv[0] - (old[0] ?? 0)), Math.abs(iv[1] - (old[1] ?? 0)));
      }
    }
    assert.ok(worst <= 0.0002, `worst difference ${String(worst)}`);
  });
  void it("the consensus had a zero-width interval; with every source off it still does", () => {
    const spec = extractPolymarketSpec(
      input("moneyline", "Bills", { confirmations: OWNER_SPEC_CONFIRMATIONS }),
    );
    const u = evUncertainty({
      spec,
      seasonType: "REG",
      pHome: 0.6,
      averagePrice: 0.55,
      probability: { kind: "consensus", books: [0.58, 0.6, 0.62], ageHours: 0 },
      price: { risk: null, filled: 1, size: 1 },
      disabled: new Set(["estimation", ...ONLY_ESTIMATION]),
    });
    assert.ok(u);
    assert.equal(u.ev.intervals["95"][0], u.ev.intervals["95"][1]);
    assert.equal(u.ev.intervals["95"][0], u.ev.central);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { atSize } from "./at-size.ts";
import type { Opportunity, Quote } from "./types.ts";

const q: Quote = {
  label: "positive",
  netEv: 0.035,
  low: 0.004,
  high: 0.066,
  price: 0.465,
  notRefunded: 0.013,
  pCentral: 0.5,
  p25: 0.48,
  p10: 0.47,
  pVoid: 0.003,
};
const opp = (at: (n: number) => Quote | null): Opportunity => ({
  contractId: "c",
  side: "yes",
  venue: "polymarket",
  gameId: "g",
  teamKey: "nfl:MIA",
  asOf: 0,
  minOrder: 5,
  maxOrder: null,
  positionLimit: null,
  liquidityLabel: "adequate",
  conservativeCapacity: 300,
  at,
  sources: {},
});

void describe("a trade at the size the user chose (Task 018, for Task 028's preview)", () => {
  void it("costs, maximum loss and payout, net EV and its interval, break-even, and the difference from the recommendation", () => {
    assert.deepEqual(
      atSize(
        opp(() => q),
        100,
        1,
        80,
      ),
      {
        contracts: 100,
        quote: q,
        totalCostUsd: 46.5,
        maxLossUsd: 46.5,
        maxPayoutUsd: 100,
        netEvUsd: 3.5,
        netEvIntervalUsd: [0.4, 6.6],
        breakEvenProbability: 0.465,
        marginOverBreakEven: 0.035,
        overRecommendation: 20,
      },
    );
  });
  void it("is null when the size cannot be evaluated or does not fill, or the payout is unknown", () => {
    assert.equal(
      atSize(
        opp(() => null),
        100,
        1,
        80,
      ),
      null,
    );
    assert.equal(
      atSize(
        opp(() => q),
        0,
        1,
        80,
      ),
      null,
    );
    assert.equal(
      atSize(
        opp(() => q),
        10,
        0,
        80,
      ),
      null,
    );
  });
});

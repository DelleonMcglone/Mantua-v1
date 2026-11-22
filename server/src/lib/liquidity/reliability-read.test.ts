import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  reliabilityFor,
  type LevelReliability,
  type VenueReliability,
} from "./reliability-read.ts";

const level = (fragileShare: number | null, refillShare: number | null): LevelReliability => ({
  fragileShare,
  refillShare,
  appearances: 100,
  refillEvents: 40,
  dentedEvents: 5,
  medianRecoveryMs: null,
  samePriceRefillShare: null,
  medianPriceMove: null,
});
const venue: VenueReliability = {
  ...level(0.39, 0.09),
  pulledBeforeTrade: 0.03,
  byLevel: { tight: level(0.1, 0.7), medium: level(0.3, 0.4), wide: level(null, null) },
};

void describe("reliabilityFor (Task 017): a book is judged by its own liquidity level", () => {
  void it("a 1¢ book uses the tight level, a 2¢ book the medium level", () => {
    assert.deepEqual(reliabilityFor(venue, 0.01), {
      level: "tight",
      fragileShare: 0.1,
      refillShare: 0.7,
    });
    assert.deepEqual(reliabilityFor(venue, 0.02), {
      level: "medium",
      fragileShare: 0.3,
      refillShare: 0.4,
    });
  });
  void it("a level with too few events is unmeasured there: the venue's pooled numbers are not borrowed", () => {
    assert.deepEqual(reliabilityFor(venue, 0.08), {
      level: "wide",
      fragileShare: null,
      refillShare: null,
    });
    assert.deepEqual(reliabilityFor(venue, null), {
      level: "wide",
      fragileShare: null,
      refillShare: null,
    });
  });
});

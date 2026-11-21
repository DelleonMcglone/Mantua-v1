import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { selectMainLines } from "./main-lines.ts";
import type { MarketKind, VenueContract } from "./model.ts";
import { CONTRACTS } from "./feed-fake.ts";

const base = CONTRACTS[0];
const c = (
  marketId: string,
  kind: MarketKind,
  liq: number | null,
  label = "A",
  quotedSpread: number | null = null,
): VenueContract => ({
  ...base,
  marketId,
  contractId: `${marketId}-${label}`,
  marketKind: kind,
  outcomeLabel: label,
  stats: { ...base.stats, liquidityUsd: liq },
  quotedSpread,
});

void describe("selectMainLines (Task 012: follow the main lines, not all ~56 markets a game)", () => {
  const all = [
    c("ml", "moneyline", 5),
    c("ml", "moneyline", 5, "B"),
    c("s1", "spread", 900),
    c("s1", "spread", 900, "B"),
    c("s2", "spread", 5000),
    c("s3", "spread", 2000),
    c("s4", "spread", 50),
    c("t1", "total", 99),
    c("t2", "total", 100),
    c("t3", "total", null),
  ];
  const kept = selectMainLines(all);
  void it("keeps the moneyline whatever its liquidity, with both its contracts", () => {
    assert.equal(kept.filter((x) => x.marketId === "ml").length, 2);
  });
  void it("with no quoted spread, keeps the two most liquid spread markets with both contracts", () => {
    assert.deepEqual(
      [...new Set(kept.filter((x) => x.marketKind === "spread").map((x) => x.marketId))],
      ["s2", "s3"],
    );
  });
  void it("drops lines under $100 of liquidity or with none published", () => {
    assert.deepEqual(
      kept.filter((x) => x.marketKind === "total").map((x) => x.marketId),
      ["t2"],
    );
  });
  void it("the tightest books win: narrowest quoted spread first, liquidity breaks ties", () => {
    const lines = [
      c("w", "spread", 9000, "A", 0.2),
      c("n1", "spread", 300, "A", 0.01),
      c("n2", "spread", 800, "A", 0.01),
      c("x", "spread", 500, "A", null),
    ];
    assert.deepEqual(
      selectMainLines(lines).map((x) => x.marketId),
      ["n1", "n2"],
    );
  });
});

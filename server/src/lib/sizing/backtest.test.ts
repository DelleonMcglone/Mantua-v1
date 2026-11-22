import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import { chooseDefault, sizingBacktest, type BacktestItem } from "./backtest.ts";
import { CAPITAL, opp, quoteAt, settings, T } from "./size-fake.ts";

const DAY = 86_400_000;
/** One bet per slate at 0.50 with a true win rate `p`; the fixture's quote says 0.60 central, 0.56 conservative. */
function items(n: number, p: number, seed: number, over = {}): BacktestItem[] {
  const r = seededRandom(seed);
  return Array.from({ length: n }, (_, k) => ({
    opp: opp({
      contractId: `c${String(k)}`,
      gameId: `g${String(k)}`,
      teamKey: `nfl:T${String(k)}`,
      asOf: T + k * 7 * DAY,
      ...over,
    }),
    season: 2026 + Math.floor(k / 50),
    payout: r() < p ? 1 : 0,
    voided: false,
  }));
}
const base = settings();

void describe("sizing backtest (Task 018; simulations on synthetic bets)", () => {
  void it("one winning bet, by hand: flat stakes $100 → 200 contracts × (1 − 0.50) = +$100 = +1%; quarter Kelly stakes $300 → +3%", () => {
    const one: BacktestItem[] = [{ opp: opp(), season: 2026, payout: 1, voided: false }];
    const rows = sizingBacktest(one, base, CAPITAL);
    const ret = (name: string) => rows.find((r) => r.rule === name)?.totalReturn;
    assert.deepEqual(
      [ret("flat stake"), ret("Kelly × 0.1"), ret("Kelly × 0.25"), ret("Kelly × 0.5")],
      [0.01, 0.012, 0.03, 0.06],
    );
    assert.ok(rows.every((r) => r.bets === 1));
  });
  void it("a loss costs the stake; a void costs only what is not refunded", () => {
    const lost: BacktestItem[] = [{ opp: opp(), season: 2026, payout: 0, voided: false }];
    assert.equal(
      sizingBacktest(lost, base, CAPITAL).find((r) => r.rule === "Kelly × 0.25")?.totalReturn,
      -0.03,
    );
    const voided: BacktestItem[] = [{ opp: opp(), season: 2026, payout: 0, voided: true }];
    // 600 contracts × 0.01 of fees kept = −$6
    assert.equal(
      sizingBacktest(voided, base, CAPITAL).find((r) => r.rule === "Kelly × 0.25")?.totalReturn,
      -0.0006,
    );
  });
  void it("a real edge: larger fractions return more and draw down more; every rule reports its path", () => {
    const rows = sizingBacktest(items(150, 0.6, 3), base, CAPITAL);
    const k = (f: number) => rows.find((r) => r.kellyFraction === f);
    assert.ok((k(0.5)?.totalReturn ?? 0) > (k(0.1)?.totalReturn ?? 0));
    assert.ok((k(0.5)?.maxDrawdown ?? 0) > (k(0.1)?.maxDrawdown ?? 0));
    assert.ok((k(0.5)?.volatility ?? 0) > (k(0.1)?.volatility ?? 0));
    assert.ok(
      rows.every(
        (r) => r.longestLosingStreak >= 1 && r.totalReturnCi !== null && r.resampledBy === "season",
      ),
    );
  });
  void it("how often a cap decided the size", () => {
    const tight = sizingBacktest(items(20, 0.6, 4, { conservativeCapacity: 50 }), base, CAPITAL);
    assert.equal(tight.find((r) => r.rule === "Kelly × 0.25")?.capsBindingShare, 1);
    assert.equal(
      sizingBacktest(items(20, 0.6, 4), base, CAPITAL).find((r) => r.rule === "Kelly × 0.25")
        ?.capsBindingShare,
      0,
    );
  });
  void it("seeded: the same bets give the same resampled figures", () => {
    assert.deepEqual(
      sizingBacktest(items(60, 0.6, 5), base, CAPITAL),
      sizingBacktest(items(60, 0.6, 5), base, CAPITAL),
    );
  });
});

void describe("choosing the default", () => {
  void it("no sizeable bet (the current signal set): no trades, said plainly", () => {
    const unapproved = items(30, 0.6, 6, { at: quoteAt(0, { label: "no approved signal" }) });
    const rows = sizingBacktest(unapproved, base, CAPITAL);
    assert.ok(rows.every((r) => r.bets === 0 && r.totalReturn === 0));
    const d = chooseDefault(rows);
    assert.deepEqual([d.mode, d.kellyFraction], ["no_trades", null]);
    assert.match(d.why, /^No rule placed a bet/);
    assert.equal(chooseDefault(sizingBacktest([], base, CAPITAL)).mode, "no_trades");
  });
  void it("an edge that is not there (the quote says 0.60, the truth is 0.45): no rule makes money → no trades", () => {
    const d = chooseDefault(sizingBacktest(items(200, 0.45, 7), base, CAPITAL));
    assert.deepEqual(
      [d.mode, d.why],
      ["no_trades", "No rule made money after costs in the simulation."],
    );
  });
  void it("a real edge: a Kelly fraction is chosen, preferring the lower chance of a deep loss within the return's interval", () => {
    const rows = sizingBacktest(items(200, 0.6, 8), base, CAPITAL);
    const d = chooseDefault(rows);
    assert.equal(d.mode, "sized");
    assert.ok(d.kellyFraction !== null && [0.1, 0.25, 0.5].includes(d.kellyFraction));
    const chosen = rows.find((r) => r.kellyFraction === d.kellyFraction);
    const half = rows.find((r) => r.kellyFraction === 0.5);
    assert.ok(
      (chosen?.probabilityBelowLossThreshold ?? 1) <= (half?.probabilityBelowLossThreshold ?? 0),
    );
  });
});

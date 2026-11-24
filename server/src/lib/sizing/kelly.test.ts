import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { kellyStake, probabilityOfLoss } from "./kelly.ts";
import { paperPortfolio, withPositions } from "./portfolio.ts";
import { readSettings, settingsAt } from "./settings.ts";

const near = (a: number, b: number, tol = 1e-6) => {
  assert.ok(Math.abs(a - b) < tol, `${String(a)} vs ${String(b)}`);
};

void describe("Kelly stake for a $1 contract (Task 018, hand-computed)", () => {
  void it("YES at 0.50 with p = 0.60: (0.60 − 0.50) / (1 − 0.50) = 0.20", () => {
    near(kellyStake({ p: 0.6, c: 0.5, pVoid: 0, notRefunded: 0 }), 0.2);
  });
  void it("NO is the other token: p = 0.40 at 0.30 → (0.40 − 0.30) / 0.70 = 0.142857", () => {
    near(kellyStake({ p: 0.4, c: 0.3, pVoid: 0, notRefunded: 0 }), 1 / 7);
  });
  void it("no edge or a negative edge: zero, never a negative stake", () => {
    assert.equal(kellyStake({ p: 0.5, c: 0.5, pVoid: 0, notRefunded: 0 }), 0);
    assert.equal(kellyStake({ p: 0.4, c: 0.5, pVoid: 0, notRefunded: 0 }), 0);
  });
  void it("a void that refunds everything scales nothing: the same 0.20", () => {
    // win (1−v)p at +1, lose (1−v)(1−p) at −1, void v at 0 → f* = p − (1 − p) = 0.2 at c = 0.5
    near(kellyStake({ p: 0.6, c: 0.5, pVoid: 0.1, notRefunded: 0 }), 0.2);
  });
  void it("a void that keeps the fees lowers the stake: solved against the first-order condition", () => {
    const i = { p: 0.6, c: 0.5, pVoid: 0.1, notRefunded: 0.01 };
    const f = kellyStake(i);
    // 0.54 × 1/(1 + f) − 0.36/(1 − f) − 0.1 × 0.02/(1 − 0.02 f) = 0
    near(0.54 / (1 + f) - 0.36 / (1 - f) - (0.1 * 0.02) / (1 - 0.02 * f), 0, 1e-6);
    assert.ok(f < 0.2 && f > 0.19);
  });
  void it("near 1¢ and 99¢ Kelly is jumpy, so the ceiling caps it", () => {
    near(kellyStake({ p: 0.05, c: 0.01, pVoid: 0, notRefunded: 0 }), 0.04 / 0.99);
    assert.equal(kellyStake({ p: 0.999, c: 0.99, pVoid: 0, notRefunded: 0 }, 0.1), 0.1);
    assert.equal(kellyStake({ p: 0.6, c: 1, pVoid: 0, notRefunded: 0 }), 0);
  });
  void it("probability of loss: no payout, and a void when fees are kept", () => {
    near(probabilityOfLoss({ p: 0.6, pVoid: 0, notRefunded: 0.01 }), 0.4);
    near(probabilityOfLoss({ p: 0.6, pVoid: 0.1, notRefunded: 0.01 }), 0.46);
    near(probabilityOfLoss({ p: 0.6, pVoid: 0.1, notRefunded: 0 }), 0.36);
  });
});

void describe("PortfolioState (paper implementation) and versioned settings", () => {
  const pos = (gameId: string, teamKey: string, costUsd: number, openedAt = 0) => ({
    contractId: `${gameId}:${teamKey}`,
    gameId,
    teamKey,
    contracts: 100,
    costUsd,
    openedAt,
  });
  void it("capital, available capital, exposure by filter, and what was committed since a time", () => {
    const p = paperPortfolio(10_000, [
      pos("g1", "nfl:BUF", 300, 100),
      pos("g2", "nfl:KC", 200, 500),
    ]);
    assert.deepEqual(
      [
        p.capitalUsd(),
        p.availableUsd(),
        p.exposureUsd(),
        p.exposureUsd((x) => x.gameId === "g1"),
        p.committedSince(400),
      ],
      [10_000, 9_500, 500, 300, 200],
    );
    assert.equal(withPositions(p, [pos("g3", "nfl:SF", 100)]).exposureUsd(), 600);
  });
  void it("capital fully committed: available is zero, never negative", () => {
    assert.equal(paperPortfolio(500, [pos("g1", "nfl:BUF", 800)]).availableUsd(), 0);
  });
  void it("settings are versioned data: the version in force at as_of, none before the first", () => {
    const { versions, paperCapitalUsd } = readSettings();
    assert.equal(paperCapitalUsd, 10_000);
    const v1 = settingsAt(versions, Date.parse("2026-11-22T12:00:00Z"));
    assert.deepEqual(
      [
        v1?.version,
        v1?.settings.mode,
        v1?.settings.kellyFraction,
        v1?.settings.conservativePercentile,
      ],
      [1, "no_trades", 0.25, 25],
    );
    assert.equal(settingsAt(versions, Date.parse("2026-11-01T00:00:00Z")), null);
    const last = versions.at(-1);
    assert.ok(last);
    const next = last.version + 1;
    const later = [
      ...versions,
      { ...last, version: next, validFrom: Date.parse("2026-12-01T00:00:00Z") },
    ];
    assert.equal(settingsAt(later, Date.parse("2026-11-30T23:59:59Z"))?.version, last.version);
    assert.equal(settingsAt(later, Date.parse("2026-12-01T00:00:00Z"))?.version, next);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  fitEfficiency,
  marginToProb,
  matchupFeatures,
  predictHomeBps,
  type TrainingGame,
} from "./efficiency-model.ts";
import type { TeamStrengthSnapshot } from "./snapshot.ts";

function snap(over: Partial<TeamStrengthSnapshot>): TeamStrengthSnapshot {
  return {
    teamId: "A",
    opponentId: "B",
    season: 2026,
    week: 5,
    seasonType: "REG",
    asOfDate: "2026-10-10",
    source: "nflverse-pbp",
    sourcePublishedAt: null,
    sourceIngestedAt: "x",
    featureVersion: "v",
    priorRating: 1500,
    games: 4,
    plays: 240,
    rawOffEpa: 0.05,
    rawDefEpa: -0.02,
    rawSuccess: 0.45,
    adjOffEpa: 0.06,
    adjDefEpa: -0.03,
    strengthOfSchedule: 1500,
    missingness: [],
    ...over,
  };
}

void describe("Candidate 2 — efficiency model (Task 085)", () => {
  void it("matchup features are home minus away, defence sign-flipped, prior scaled, and neutral drops the home term", () => {
    const h = snap({ adjOffEpa: 0.1, adjDefEpa: -0.05, priorRating: 1550 });
    const a = snap({ teamId: "B", adjOffEpa: 0.0, adjDefEpa: 0.05, priorRating: 1450 });
    const x = matchupFeatures(h, a, false);
    assert.ok(Math.abs(x.dOff - 0.1) < 1e-12);
    assert.ok(Math.abs(x.dDef - 0.1) < 1e-12); // away allows +0.05, home allows −0.05 → home better by 0.1
    assert.ok(Math.abs(x.dPrior - 4) < 1e-12); // 100 points / 25
    assert.equal(x.home, 1);
    assert.deepEqual(x.fallbacks, []);
    assert.equal(matchupFeatures(h, a, true).home, 0);
  });

  void it("missing inputs fall back to zero and say so; ablations zero their term", () => {
    const h = snap({ adjOffEpa: null, adjDefEpa: null, priorRating: null, games: 0 });
    const a = snap({ teamId: "B" });
    const x = matchupFeatures(h, a, false);
    assert.deepEqual(x.fallbacks, ["A:no_offence", "A:no_defence", "A:no_prior"]);
    assert.equal(matchupFeatures(snap({}), a, false, { home: true }).home, 0);
    assert.equal(matchupFeatures(snap({ priorRating: 1600 }), a, false, { prior: true }).dPrior, 0);
    assert.equal(matchupFeatures(snap({ adjOffEpa: 0.5 }), a, false, { efficiency: true }).dOff, 0);
    // Opponent-adjust ablation reads the raw numbers instead.
    assert.ok(
      Math.abs(
        matchupFeatures(snap({ rawOffEpa: 0.2, adjOffEpa: 0.9 }), a, false, {
          opponentAdjust: true,
        }).dOff -
          (0.2 - 0.05),
      ) < 1e-12,
    );
  });

  void it("fits a margin model on training games and maps margin to probability through a fitted σ", () => {
    // Synthetic: margin = 40·dOff + 3·home + noise-free; home wins iff margin > 0.
    const train: TrainingGame[] = [];
    for (let i = 0; i < 60; i += 1) {
      const dOff = (i % 7) * 0.05 - 0.15;
      const home = i % 2;
      const margin = 40 * dOff + 3 * home;
      train.push({
        x: { dOff, dDef: 0, dPrior: 0, home, fallbacks: [] },
        margin,
        homeWon: margin > 0 ? 1 : 0,
      });
    }
    const fit = fitEfficiency(train, 0.01);
    // Ridge shrinks slightly and the home column is correlated with dOff by construction.
    assert.ok(Math.abs(fit.beta.off - 40) < 1.5, String(fit.beta.off));
    assert.ok(Math.abs(fit.beta.home - 3) < 1.5, String(fit.beta.home));
    assert.ok(fit.sigma >= 6 && fit.sigma <= 24);
    assert.equal(fit.trainGames, 60);
    // Equal teams, neutral site → 50%.
    assert.equal(
      predictHomeBps(fit, { dOff: 0, dDef: 0, dPrior: 0, home: 0, fallbacks: [] }),
      5000,
    );
    assert.ok(
      predictHomeBps(fit, { dOff: 0.1, dDef: 0, dPrior: 0, home: 1, fallbacks: [] }) > 5000,
    );
  });

  void it("marginToProb is symmetric around zero", () => {
    assert.ok(Math.abs(marginToProb(0, 13.5) - 0.5) < 1e-12);
    assert.ok(Math.abs(marginToProb(7, 13.5) + marginToProb(-7, 13.5) - 1) < 1e-12);
  });
});

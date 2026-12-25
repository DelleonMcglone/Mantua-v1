import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { payoutRouteViolations } from "./payout-route-check.ts";

/** The modules that value positions against venue prices (Stage 2 gate check 4; fixes F4-1..F4-3), and their feeders. */
export const PRICE_COMPARISON_MODULES = [
  "lib/scenarios/position-payout.ts",
  "lib/scenarios/slate-outcomes.ts",
  "lib/scenarios/slate-pnl.ts",
  "lib/scenarios/slate-risk.ts",
  "lib/scenarios/table.ts",
  "scripts/scenario-report.ts",
  "lib/exposure/risk.ts",
  "lib/exposure/check.ts",
  "lib/exposure/fit.ts",
  "lib/exposure/fit-read.ts",
  "lib/exposure/positions-read.ts",
  "lib/exposure/get-exposure.ts",
  "lib/exposure/rules-read.ts",
  "lib/risk/forward-read.ts",
  "lib/risk/forward-positions.ts",
  "lib/attribution/links-read.ts",
  "lib/attribution/trades-read.ts",
  "lib/attribution/clv.ts",
  "lib/portfolio-intel/change-analysis.ts",
  "lib/portfolio-intel/change-report.ts",
  "lib/portfolio-intel/constraints.ts",
  "lib/portfolio-intel/context.ts",
  "lib/portfolio-intel/dependency.ts",
  "lib/portfolio-intel/forecast-read.ts",
  "lib/portfolio-intel/models-read.ts",
  "lib/portfolio-intel/optimizer-internal.ts",
  "lib/portfolio-intel/optimizer.ts",
  "lib/portfolio-intel/payout-rule.ts",
  "lib/portfolio-intel/portfolio-read.ts",
  "lib/portfolio-intel/portfolio-view.ts",
  "lib/portfolio-intel/quote.ts",
  "lib/portfolio-intel/request-types.ts",
  "lib/portfolio-intel/request.ts",
  "lib/portfolio-intel/risk-state-read.ts",
  "lib/portfolio-intel/scenario-risk.ts",
  "lib/portfolio-intel/sensitivity.ts",
  "lib/portfolio-intel/types.ts",
  "lib/portfolio-intel/view-read.ts",
  "lib/preview/routing-account.ts",
];
const SRC = new URL("../../", import.meta.url);
const check = (src: string) => payoutRouteViolations(src).map((v) => v.why);

void describe("Stage 2 gate check 4, extended: no raw P(home) reaches a price comparison (Task 029 fix F4)", () => {
  void it("every module that values positions against prices routes P(home) only into a payout function", () => {
    for (const f of PRICE_COMPARISON_MODULES) {
      const v = payoutRouteViolations(readFileSync(new URL(f, SRC), "utf8"), f);
      assert.deepEqual(v, [], `${f}: ${JSON.stringify(v)}`);
    }
  });
  void it("every portfolio-intel file is on the list, so a new one cannot be left out", () => {
    const dir = "lib/portfolio-intel/";
    assert.deepEqual(
      PRICE_COMPARISON_MODULES.filter((f) => f.startsWith(dir)),
      readdirSync(new URL(dir, SRC))
        .filter((f) => f.endsWith(".ts") && !/(\.test|-fake)\.ts$/.test(f))
        .map((f) => `${dir}${f}`)
        .sort(),
    );
  });
  void it("it finds the three findings as they were before the fix", () => {
    // F4-1 (scenarios/slate-pnl.ts, slate-risk.ts): settled with the raw P(home)
    assert.ok(check("const x = rand() < g.pHome;").length > 0);
    assert.ok(check("const w = a * (wins[k] ? g.pHome : 1 - g.pHome);").length > 0);
    assert.ok(check("const cut = used.map((g) => inverseNormal(g.pHome));").length > 0);
    // F4-2 (risk/forward-read.ts): the open positions' probability
    assert.ok(
      check(`const h = ex.pHome.get(p.gameId);
        const o = { stake: p.cost, p: h === undefined ? p.cost / p.contracts : p.paysOnHome ? h : 1 - h };`)
        .length > 0,
    );
    // F4-3 (attribution/links-read.ts): CLV against the closing consensus
    assert.ok(
      check(`const home = c ? Number(c.homeProb) : NaN;
        const consensus = home > 0 && home < 1 ? (team === game.homeTeamKey ? home : 1 - home) : null;
        return { price, consensus };`).length > 0,
    );
  });
  void it("plumbing and payout functions pass: range checks, equality, a pHome field or map, Task 013's functions", () => {
    assert.deepEqual(
      check(`const p = c ? Number(c.homeProb) : NaN;
        if (p > 0 && p < 1) pHome.set(g.gameId, p);
        const game = { gameId, pHome: c.pHome.get(gameId) ?? null };
        const e = payoutProbability(spec, outcomeProbs(p, "REG"));
        const r = payoutRegions(rule, game.pHome, price, true);
        if (t.pHome === null) skip();`),
      [],
    );
  });
  void it("a local named like a raw one elsewhere in the file is not confused with it", () => {
    assert.deepEqual(
      check(`for (const g of games) { const p = Number(c.homeProb); pHome.set(g.gameId, p); }
        for (const p of open) total += p.cost * 2;`),
      [],
    );
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { marketLabel, outcomeName } from "./market-label.ts";

void test("a team market keeps the wording the NFL has always had", () => {
  assert.equal(marketLabel(0, "Raiders", "Chiefs"), "Raiders to beat Chiefs");
  assert.equal(marketLabel(1, "Raiders", "Chiefs"), "Chiefs to beat Raiders");
  assert.equal(outcomeName(0, "Raiders", "Chiefs"), "Raiders");
  assert.equal(outcomeName(1, "Raiders", "Chiefs"), "Chiefs");
});

void test("a Draw market is named as a draw, never as a team", () => {
  assert.equal(marketLabel(2, "Liverpool", "Everton"), "Draw, Liverpool v Everton");
  assert.equal(outcomeName(2, "Liverpool", "Everton"), "Draw");
});

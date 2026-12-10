import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSourceTool, pillFor } from "./source-pills.ts";

void describe("source pills", () => {
  void it("labels Mantua's own reads by category", () => {
    assert.deepEqual(pillFor("get_player_injury_status"), {
      provider: "Mantua",
      category: "injuries",
    });
  });
  void it("labels the season analysis and the forecast record (Tasks 115, 119)", () => {
    assert.deepEqual(pillFor("mantua_season_analysis"), {
      provider: "Mantua",
      category: "season analysis",
    });
    assert.deepEqual(pillFor("mantua_forecast_calibration"), {
      provider: "Mantua",
      category: "forecast record",
    });
  });
  void it("has no pill for the removed paid-marketplace tools", () => {
    assert.equal(isSourceTool("call_paid_service"), false);
    assert.equal(pillFor("search_paid_services"), null);
  });
  void it("leaves money-moving and wallet tools as ordinary steps", () => {
    assert.equal(isSourceTool("mantua_execute_trade"), false);
    assert.equal(isSourceTool("manage_wallet"), false);
    assert.equal(pillFor("send"), null);
  });
});

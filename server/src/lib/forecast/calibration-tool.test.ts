/**
 * Task 119 — `mantua_forecast_calibration`: the input is validated and
 * the ledger is read once, for the league asked for.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forecastCalibrationTool } from "./calibration-tool.ts";
import { games, NOW } from "./calibration-fixture.ts";

void describe("forecastCalibrationTool", () => {
  void it("reads the ledger once and passes the scope through", async () => {
    let reads = 0;
    const r = await forecastCalibrationTool(
      {
        read: () => {
          reads += 1;
          return Promise.resolve(games("a", 30, 20));
        },
      },
      { league: "NFL" },
      new Date(NOW),
    );
    assert.equal(reads, 1);
    assert.equal(r.games, 30);
    assert.deepEqual(r.scope, { league: "nfl" });
  });

  void it("says whose record it is", async () => {
    const r = await forecastCalibrationTool({ read: () => Promise.resolve([]) }, {}, new Date(NOW));
    assert.match(r.model, /own estimator.*score model.*not in this/);
  });

  void it("rejects an unknown field and a malformed league", async () => {
    const deps = { read: () => Promise.resolve([]) };
    await assert.rejects(
      forecastCalibrationTool(deps, { team: "Eagles" }, new Date(NOW)),
      /invalid input/,
    );
    await assert.rejects(
      forecastCalibrationTool(deps, { league: "nfl; drop" }, new Date(NOW)),
      /invalid input/,
    );
  });
});

/**
 * Task 116 — head-to-head, season analysis and team stats as comparisons.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { headToHeadAdapter, seasonAdapter, teamStatsLine } from "./adapter-teams.ts";
import { teamStats } from "./fixtures.ts";
import type { TeamComparison } from "./visualization-types.ts";

const ctx = { steps: [] };
const teams = [{ name: "Philadelphia Eagles" }, { name: "Dallas Cowboys" }];

void describe("teamStatsLine", () => {
  void it("reads the official record, else the derived one, else nothing", () => {
    const official = teamStatsLine(teamStats("Philadelphia Eagles", { wins: 10, losses: 3 }));
    assert.equal(official?.source, "official standings feed");
    const derived = teamStatsLine({
      status: "ok",
      team: { name: "Dallas Cowboys" },
      derivedRecord: {
        wins: 6,
        losses: 7,
        ties: 0,
        season: "2026",
        pointsFor: 280,
        pointsAgainst: 300,
      },
    });
    assert.equal(derived?.source, "finished regular-season games on file");
    // The shape older end-to-end fixtures send: no chart, no error.
    assert.equal(teamStatsLine({ record: "7-3" }), null);
    assert.equal(teamStatsLine({ status: "ok", team: { name: "X" }, record: "7-3" }), null);
  });
});

void describe("headToHeadAdapter", () => {
  void it("draws meetings won, with the meetings counted", () => {
    const [v] = headToHeadAdapter(
      {
        status: "ok",
        teams,
        summary: { "Philadelphia Eagles": 6, "Dallas Cowboys": 3, ties: 1 },
      },
      ctx,
    ) as TeamComparison[];
    assert.deepEqual([v.metrics[0]?.left, v.metrics[0]?.right], [6, 3]);
    assert.equal(v.metrics[0]?.leftNote, "10 meetings in this read, 1 tied");
  });

  void it("draws nothing without a meeting or without both teams", () => {
    assert.deepEqual(headToHeadAdapter({ status: "ok", teams, games: [] }, ctx), []);
    assert.deepEqual(
      headToHeadAdapter(
        {
          status: "ok",
          teams,
          summary: { "Philadelphia Eagles": 0, "Dallas Cowboys": 0, ties: 0 },
        },
        ctx,
      ),
      [],
    );
    assert.deepEqual(headToHeadAdapter({ status: "ambiguous" }, ctx), []);
  });
});

void describe("seasonAdapter", () => {
  const side = (name: string, above: number, covers: number, label: string) => ({
    name,
    vsMarket: {
      moneyline: { games: 13, winsAbove: { value: above, lo: -1, hi: 3 }, label },
      spread: { covers, nonCovers: 12 - covers, coverRate: { value: covers / 12 }, label },
    },
    trends: {
      turnovers: { games: 13, marginPerGame: 0.4 },
      recentForm: { games: 4, avgMargin: -3.5, label: "too few to judge" },
    },
  });
  const result = {
    status: "ok",
    season: 2026,
    asOf: "2026-12-10T02:00:00.000Z",
    team: side("Philadelphia Eagles", 1.8, 8, "within the noise"),
    opponent: side("Dallas Cowboys", -1.2, 5, "within the noise"),
  };

  void it("pairs each season figure with its games and its noise label", () => {
    const [v] = seasonAdapter(result, ctx) as TeamComparison[];
    assert.deepEqual(
      v.metrics.map((m) => [m.key, m.left, m.right]),
      [
        ["winsAbove", 1.8, -1.2],
        ["coverRate", 67, 42],
        ["turnoverMargin", 0.4, 0.4],
        ["recentMargin", -3.5, -3.5],
      ],
    );
    assert.equal(v.metrics[0]?.leftNote, "13 games · within the noise");
    assert.equal(v.metrics[1]?.rightNote, "12 games · within the noise");
    assert.match(v.notes[0], /not a forecast/);
  });

  void it("draws nothing for one team, and leaves out a figure one side lacks", () => {
    assert.deepEqual(seasonAdapter({ ...result, opponent: undefined }, ctx), []);
    const noTurnovers = {
      ...result.opponent,
      trends: { recentForm: result.opponent.trends.recentForm },
    };
    const [v] = seasonAdapter({ ...result, opponent: noTurnovers }, ctx) as TeamComparison[];
    assert.equal(
      v.metrics.some((m) => m.key === "turnoverMargin"),
      false,
    );
  });
});

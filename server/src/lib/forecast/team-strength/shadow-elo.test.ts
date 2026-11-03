import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ProviderEvent } from "../../sports/provider.ts";
import { ELO_SEED_2026, ELO_SEED_2026_PARAMS } from "./elo-seed-2026.ts";
import {
  checkpointFor,
  planShadowForecasts,
  SHADOW_ELO_VERSION,
  SHADOW_SOURCE,
} from "./shadow-elo.ts";

const KICK = Date.parse("2026-11-05T01:15:00Z") / 1000;
function ev(over: Partial<ProviderEvent> = {}): ProviderEvent {
  return {
    providerEventId: "401873100",
    league: "nfl",
    startsAt: KICK,
    status: "scheduled",
    home: { providerId: "1", key: "nfl:BAL", name: "Baltimore Ravens", abbreviation: "BAL" },
    away: { providerId: "2", key: "nfl:JAC", name: "Jacksonville Jaguars", abbreviation: "JAX" },
    homeWinProbabilityBps: 7660,
    ...over,
  };
}
const ratings = new Map(Object.entries(ELO_SEED_2026));
const finals = { count: 120, latestAt: Date.parse("2026-11-03T01:15:00Z") };
const hoursBefore = (h: number) => new Date((KICK - h * 3600) * 1000);

void describe("shadow Elo (Task 087, D-134)", () => {
  void it("checkpoints: first inside 24 h, first inside 1 h, never after kickoff or earlier", () => {
    assert.equal(checkpointFor(30), null);
    assert.equal(checkpointFor(23), "t24");
    assert.equal(checkpointFor(0.9), "t1");
    assert.equal(checkpointFor(0), null);
    assert.equal(checkpointFor(-1), null);
  });

  void it("writes an immutable, fully provenanced row at the 24 h checkpoint", () => {
    const rows = planShadowForecasts(
      [ev()],
      ratings,
      finals,
      { recorded: new Map() },
      hoursBefore(20),
    );
    assert.equal(rows.length, 1);
    const r = rows[0];
    assert.ok(r);
    assert.equal(r.source, SHADOW_SOURCE);
    assert.equal(r.modelVersion, SHADOW_ELO_VERSION);
    assert.equal(r.outcomeIndex, 0);
    assert.equal(r.outcomeLabel, "Baltimore Ravens win");
    assert.equal(r.referenceBookBps, 7660);
    assert.equal(r.afterKickoff, false);
    assert.equal(r.marketId, null);
    const s = r.inputsSnapshot as Record<string, unknown>;
    assert.equal(s["checkpoint"], "t24");
    assert.equal(s["home"], "BAL");
    assert.equal(s["away"], "JAC");
    assert.equal(s["ratingHome"], ELO_SEED_2026["BAL"]);
    assert.equal(s["finalsUsed"], 120);
    assert.equal(s["feedLineHomeBps"], 7660);
    assert.equal(s["homePoints"], ELO_SEED_2026_PARAMS.home);
    // Probability from the seed alone: BAL (1528) vs JAC with 35 home points.
    const e = 1 / (1 + Math.pow(10, -(ELO_SEED_2026["BAL"] + 35 - ELO_SEED_2026["JAC"]) / 400));
    assert.equal(r.agentProbabilityBps, Math.round(e * 10_000));
  });

  void it("one row per checkpoint: a recorded 24 h row is not repeated, the 1 h row still lands", () => {
    const state = { recorded: new Map([["401873100", new Set<"t24" | "t1">(["t24"])]]) };
    assert.equal(planShadowForecasts([ev()], ratings, finals, state, hoursBefore(20)).length, 0);
    const t1 = planShadowForecasts([ev()], ratings, finals, state, hoursBefore(0.5));
    assert.equal(t1.length, 1);
    assert.equal((t1[0]?.inputsSnapshot as Record<string, unknown>)["checkpoint"], "t1");
  });

  void it("skips games that are not scheduled, not NFL, or whose teams have no rating — no invented numbers", () => {
    assert.equal(
      planShadowForecasts(
        [ev({ status: "in_progress" })],
        ratings,
        finals,
        { recorded: new Map() },
        hoursBefore(0.5),
      ).length,
      0,
    );
    assert.equal(
      planShadowForecasts(
        [ev({ league: "wnba" })],
        ratings,
        finals,
        { recorded: new Map() },
        hoursBefore(2),
      ).length,
      0,
    );
    const unknown = ev({
      home: { providerId: "9", key: "nfl:XXX", name: "Nobody", abbreviation: "XXX" },
    });
    assert.equal(
      planShadowForecasts([unknown], ratings, finals, { recorded: new Map() }, hoursBefore(2))
        .length,
      0,
    );
  });

  void it("the seed covers all 32 teams with canonical keys", () => {
    assert.equal(Object.keys(ELO_SEED_2026).length, 32);
    assert.ok("JAC" in ELO_SEED_2026 && "LA" in ELO_SEED_2026 && "WAS" in ELO_SEED_2026);
    assert.ok(!("JAX" in ELO_SEED_2026));
  });
});

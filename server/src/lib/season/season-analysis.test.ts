/**
 * Task 115 — the assembled season: games, the playoff picture and the
 * track record from one set of stored rows.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  analyzeSeason,
  matchupSeasonText,
  seedNoteOf,
  type SeasonRows,
} from "./season-analysis.ts";
import type { ScoredRecord } from "../forecast/scoring.ts";

const KICK = new Date("2026-11-01T18:00:00Z");
const event = (id: string, at: Date, status = "final") => ({
  providerEventId: id,
  startsAt: at,
  status,
  seasonType: "regular",
  homeTeamKey: "nfl:KC",
  awayTeamKey: "nfl:DEN",
  homeTeam: "Chiefs",
  awayTeam: "Broncos",
  homeScore: status === "final" ? 24 : null,
  awayScore: status === "final" ? 17 : null,
  teamTotals: null,
});
const ledger = (id: string): ScoredRecord => ({
  id,
  sessionId: "s",
  marketId: "m",
  providerEventId: id,
  league: "nfl",
  eventStartsAt: KICK,
  createdAt: new Date(KICK.getTime() - 3_600_000),
  outcomeIndex: 0,
  agentBps: 6000,
  referenceBookBps: 5500,
  referencePoolBps: null,
  closingBps: null,
  closingCapturedAfterKickoff: false,
  liquidityUsdc: null,
  confidence: null,
  source: "chat",
  action: "no_trade",
  modelVersion: "v",
  afterKickoff: false,
  checkpoint: null,
  outcome: 1,
  voided: false,
});

const rows: SeasonRows = {
  events: [
    event("espn-1", KICK),
    event("sr-1", new Date(KICK.getTime() + 600_000)),
    event("next", new Date("2026-12-20T18:00:00Z"), "scheduled"),
  ],
  lines: {
    "espn-1": [
      { observedAt: new Date(KICK.getTime() - 60_000), homeImpliedBps: 5800, spread: "-2.5" },
    ],
  },
  scoringPlays: {},
  standings: [
    {
      teamKey: "nfl:KC",
      season: "2026",
      seasonType: "regular",
      wins: 1,
      losses: 0,
      ties: 0,
      conferenceRank: 3,
      updatedAt: KICK,
    },
  ],
  ledger: [ledger("sr-1"), ledger("espn-1")],
};

void describe("analyzeSeason", () => {
  const a = analyzeSeason(2026, rows, Date.parse("2026-12-10T00:00:00Z"));

  void it("merges twins into one game and maps both ids to it", () => {
    assert.equal(a.games.length, 1);
    assert.equal(a.games[0].closingHomeBps, 5800);
    assert.equal(a.track.overall.games, 1);
  });

  void it("carries the playoff picture and each team's seed note", () => {
    assert.equal(a.picture.available, true);
    assert.deepEqual(seedNoteOf(a.picture, "nfl:KC"), {
      seed: 3,
      conference: "AFC",
      asOf: KICK.toISOString(),
    });
    assert.equal(seedNoteOf(a.picture, "nfl:DEN"), null);
    assert.equal(a.picture.conferences.AFC[0].remaining.games, 1);
  });

  void it("the brief's paragraph counts only games before the analysed kickoff", () => {
    const names = [
      { name: "Chiefs", key: "nfl:KC" },
      { name: "Broncos", key: "nfl:DEN" },
    ] as const;
    const at = (ms: number) =>
      matchupSeasonText(2026, rows, Date.parse("2026-12-10T00:00:00Z"), ms, ...names);
    assert.match(at(KICK.getTime()), /Chiefs: no finished games of this season are stored/);
    assert.match(at(KICK.getTime() + 86_400_000), /Chiefs: 1-0 this season/);
  });
});

/**
 * Audit A-2, A-4, A-5 (2026-12-16): the history-seeded v2 inputs, the
 * soccer 90-minute exclusion and promotion rule v2.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { historyFinals, keyMatch, mergeFinals, scheduleEloV2Version } from "./history.ts";
import { LEAGUE_ELO_PARAMS, scheduleEloVersion } from "./model.ts";
import { regulationResultUnknown } from "./regulation.ts";
import { type DatedGame, logisticFit, scoreLeaguesV2 } from "./rule-v2.ts";

void describe("A-4: soccer games decided after 90 minutes", () => {
  void it("are unknown for soccer only, from the feed's ending words", () => {
    for (const d of ["AET", "FT-Pens", "Pens", "aet", "AET (4-3 pen)"]) {
      assert.equal(regulationResultUnknown("ucl", d), true, d);
    }
    for (const d of ["FT", "Final", ""]) assert.equal(regulationResultUnknown("epl", d), false, d);
    assert.equal(regulationResultUnknown("epl", null), false);
    // Two-result sports settle on the final including overtime.
    assert.equal(regulationResultUnknown("nhl", "Final/SO"), false);
    assert.equal(regulationResultUnknown("nba", "Final/OT"), false);
  });
});

void describe("A-2: v2 seeded from team history", () => {
  const row = (
    game: string,
    team: string,
    opp: string,
    home: boolean,
    ts: number,
    os: number,
    abbr: string,
    at = 1000,
  ) => ({
    providerGameId: game,
    providerTeamId: team,
    providerOpponentId: opp,
    teamAbbreviation: abbr,
    isHome: home,
    teamScore: ts,
    opponentScore: os,
    startsAt: at,
    seasonType: "regular",
  });

  void it("keys history the schedule's way, one final per game, each side's own abbreviation", () => {
    const rows = [
      row("g1", "13", "2", true, 110, 100, "lal"),
      row("g1", "2", "13", false, 100, 110, "bos"),
      row("g2", "2", "13", true, 90, 95, "BOS", 2000),
      row("g2", "13", "2", false, 95, 90, "LAL", 2000),
      { ...row("g3", "2", "13", true, 1, 0, "BOS", 3000), seasonType: "preseason" },
    ];
    const byAbbr = historyFinals("nba", "abbreviation", rows);
    assert.deepEqual(
      byAbbr.map((g) => [g.gameId, g.home, g.away, g.homeScore, g.awayScore]),
      [
        ["g1", "nba:LAL", "nba:BOS", 110, 100],
        ["g2", "nba:BOS", "nba:LAL", 90, 95],
      ],
    );
    const byId = historyFinals("ncaam", "providerId", rows.slice(0, 2));
    assert.equal(byId[0]?.home, "ncaam:13");
  });

  void it("refuses a league whose history keys do not match its teams", () => {
    const hist = historyFinals("nba", "abbreviation", [
      row("g1", "13", "2", true, 1, 0, "LAL"),
      row("g1", "2", "13", false, 0, 1, "BOS"),
    ]);
    assert.equal(keyMatch(new Set(["nba:LAL", "nba:BOS"]), hist), 1);
    assert.equal(keyMatch(new Set(["nba:LAL", "nba:NYK", "nba:MIA", "nba:BOS"]), hist), 0.5);
  });

  void it("takes a game in both sources once, from the schedule", () => {
    const h = [
      {
        gameId: "g1",
        home: "a",
        away: "b",
        homeScore: 1,
        awayScore: 0,
        startsAt: 5,
        neutral: false,
      },
    ];
    const s = [
      {
        gameId: "g1",
        home: "a",
        away: "b",
        homeScore: 2,
        awayScore: 0,
        startsAt: 5,
        neutral: false,
      },
    ];
    const m = mergeFinals(h, s);
    assert.equal(m.length, 1);
    assert.equal(m[0]?.homeScore, 2);
  });

  void it("is its own version: v1's count is untouched", () => {
    const p = LEAGUE_ELO_PARAMS.nba;
    assert.notEqual(scheduleEloV2Version("nba", p), scheduleEloVersion("nba", p));
    assert.match(scheduleEloV2Version("nba", p), /^elo-league-v2-nba-.*-hist3$/);
  });
});

void describe("A-5: promotion rule v2", () => {
  // A deterministic generator so the simulated leagues reproduce.
  function lcg(seed: number) {
    let s = seed >>> 0;
    return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  }
  function league(
    n: number,
    opts: { modelSharper: boolean; miscal?: number; seed: number },
  ): DatedGame[] {
    const r = lcg(opts.seed);
    const out: DatedGame[] = [];
    for (let i = 0; i < n; i += 1) {
      const truth = 0.2 + 0.6 * r();
      const won = r() < truth;
      const line = 0.5 + (truth - 0.5) * 0.5; // a dull line
      const sharp = opts.modelSharper ? truth : line;
      const model = Math.min(0.99, Math.max(0.01, sharp + (opts.miscal ?? 0)));
      out.push({
        model: { home: model, away: 1 - model },
        line: { home: line, away: 1 - line },
        result: won ? 0 : 1,
        day: `2027-01-${String((i % 28) + 1).padStart(2, "0")}`,
      });
    }
    return out;
  }

  void it("recovers a known logistic slope", () => {
    const r = lcg(7);
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; i < 4000; i += 1) {
      const xi = -3 + 6 * r();
      x.push(xi);
      y.push(r() < 1 / (1 + Math.exp(-(0.3 + 0.8 * xi))) ? 1 : 0);
    }
    const f = logisticFit(x, y);
    assert.ok(f && Math.abs(f.slope - 0.8) < 0.1 && Math.abs(f.intercept - 0.3) < 0.15);
  });

  void it("a calibrated, sharper model is a candidate; one under 300 is not yet; a level model fails", () => {
    const out = scoreLeaguesV2(
      new Map([
        ["good", league(900, { modelSharper: true, seed: 1 })],
        ["thin", league(120, { modelSharper: true, seed: 2 })],
        ["level", league(900, { modelSharper: false, seed: 3 })],
      ]),
    );
    const by = new Map(out.map((s) => [s.league, s]));
    assert.equal(by.get("good")?.verdict, "candidate", JSON.stringify(by.get("good")?.reasons));
    assert.equal(by.get("thin")?.verdict, "not yet");
    assert.equal(by.get("thin")?.pHolm, null, "a league short of 300 is not in the Holm family");
    assert.equal(by.get("level")?.verdict, "fails");
  });

  void it("a badly miscalibrated model fails even when sharper", () => {
    const s = scoreLeaguesV2(
      new Map([["off", league(900, { modelSharper: true, miscal: 0.2, seed: 4 })]]),
    ).at(0);
    assert.ok(s);
    assert.equal(s.verdict, "fails");
    assert.ok(s.reasons.some((x) => /miscalibrated/.test(x)));
  });
});

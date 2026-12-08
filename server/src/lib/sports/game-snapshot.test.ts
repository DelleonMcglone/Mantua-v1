/**
 * One source of truth per game (owner's report, 2026-12-07): the quick
 * brief, the slate and the research dossier read one snapshot built by one
 * set of rules. These are the acceptance tests of that report.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  analyzeMarket,
  getHeadToHead,
  getPlayerInjuryStatus,
  getRecentGames,
  getTeamStats,
} from "./agent-sports-tools.ts";
import {
  compareFacts,
  factsOf,
  publishConsistent,
  seasonKindOf,
  type GameFacts,
  type GameSnapshot,
  type SnapshotWarning,
} from "./game-snapshot.ts";
import {
  DAL_SEA_NOW,
  dalSeaFixtures,
  depthChart,
  fakeDb,
  game,
  player,
  standing,
  team,
} from "./game-snapshot-fixtures.ts";
import { parseRosterNames, productionRosters, rosterUrl } from "./espn-roster.ts";
import { headToHeadHistory, lineHistory, movementDirection } from "./known-facts.ts";
import { slateAnalysisFrom } from "./slate-intelligence.ts";
import type { MatchupBrief } from "./matchup-brief.ts";
import { researchFurther } from "./research-further.ts";

const asRec = (v: unknown): Record<string, unknown> => v as Record<string, unknown>;

async function analyzeDalSea(over: { warn?: (w: SnapshotWarning) => void } = {}) {
  const { f, target } = dalSeaFixtures();
  const out = await analyzeMarket(
    fakeDb(f),
    { providerEventId: target.providerEventId, outcomeIndex: 0 },
    DAL_SEA_NOW,
    undefined,
    { depthChart, ...(over.warn ? { onValidationWarning: over.warn } : {}) },
  );
  assert.equal(out["status"], "ok");
  return {
    f,
    target,
    out,
    snapshot: out["snapshot"] as GameSnapshot,
    brief: out["brief"] as MatchupBrief,
  };
}

void describe("Dallas at Seattle, 2026-12-07: one snapshot", () => {
  void it("takes the point differential from the official standings: SEA +45, DAL +24", async () => {
    const { snapshot } = await analyzeDalSea();
    assert.equal(snapshot.home.name, "Seattle Seahawks");
    assert.deepEqual([snapshot.home.record?.text, snapshot.home.differential?.total], ["6-5", 45]);
    assert.deepEqual([snapshot.away.record?.text, snapshot.away.differential?.total], ["5-7", 24]);
    // Total and per game, from the same games as the record.
    assert.equal(snapshot.home.differential?.games, 11);
    assert.equal(snapshot.home.differential.perGame, 4.1);
    assert.equal(snapshot.away.differential?.games, 12);
    assert.equal(snapshot.away.differential.perGame, 2);
  });

  void it("gives the quick brief and the dossier the same record and differential", async () => {
    const { f, target, brief } = await analyzeDalSea();
    const strength = brief.keyFactors.teamStrength.text;
    assert.match(strength, /Seattle Seahawks 6-5, \+45 points \(\+4\.1 per game over 11 games\)/);
    assert.match(strength, /Dallas Cowboys 5-7, \+24 points \(\+2\.0 per game over 12 games\)/);
    // The August games made Dallas look better than Seattle; that figure is gone.
    assert.doesNotMatch(strength, /pts\/game/);

    const dossier = await researchFurther(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      { depthChart, readVenues: () => Promise.reject(new Error("venues not read in this test")) },
    );
    assert.equal(dossier["status"], "ok");
    const lines = (dossier["factLines"] as string[]).join(" ");
    assert.match(lines, /Seattle Seahawks 6-5, \+45 points \(\+4\.1 per game over 11 games\)/);
    assert.match(lines, /Dallas Cowboys 5-7, \+24 points \(\+2\.0 per game over 12 games\)/);
    const dossierBrief = dossier["brief"] as MatchupBrief;
    assert.deepEqual(compareFacts(dossier["facts"] as GameFacts, dossierBrief.facts), []);
    assert.deepEqual(compareFacts(dossier["facts"] as GameFacts, brief.facts), []);
    // No finding of the dossier states a record or margin of its own.
    const summaries = (dossier["questions"] as { findings: { summary: string }[] }[])
      .flatMap((q) => q.findings)
      .map((x) => x.summary)
      .join(" ");
    assert.doesNotMatch(summaries, /pts\/game/);
  });

  void it("leaves the August 2026 preseason game out of head-to-head and recent meetings", async () => {
    const { f, snapshot, brief } = await analyzeDalSea();
    const fileOnly = headToHeadHistory(
      { code: "SEA", name: "Seattle Seahawks" },
      { code: "DAL", name: "Dallas Cowboys" },
      [],
    );
    assert.ok(fileOnly);
    assert.equal(snapshot.headToHead?.meetings, fileOnly.meetings);
    assert.equal(snapshot.headToHead.preseasonExcluded, 1);
    assert.doesNotMatch(brief.keyFactors.headToHead.text, /2026/);
    assert.doesNotMatch(brief.keyFactors.headToHead.text, /17-7/);
    assert.equal(brief.keyFactors.headToHead.text, fileOnly.text);

    // The direct reads follow the same rule.
    const h2h = await getHeadToHead(fakeDb(f), {
      teamA: "Seattle Seahawks",
      teamB: "Dallas Cowboys",
    });
    assert.deepEqual(h2h["games"], []);
    assert.equal(h2h["preseasonGamesExcluded"], 1);
    const recent = await getRecentGames(fakeDb(f), { team: "Dallas Cowboys", limit: 20 });
    const games = recent["games"] as { startsAt: string; seasonType: string }[];
    assert.equal(games.length, 12);
    assert.ok(games.every((g) => g.seasonType === "regular"));
    assert.ok(games.every((g) => g.startsAt >= "2026-09-10"));
    // Form in the snapshot: Dallas's last five regular-season results, newest first.
    assert.deepEqual(
      snapshot.away.form.map((g) => g.result),
      ["L", "L", "W", "L", "W"],
    );
  });

  void it("counts a game stored twice once", async () => {
    // Production held the week of 2026-09-20 twice: one row from the slate
    // sync, one from the season pass, under different ids.
    const { f, target } = dalSeaFixtures();
    const twin = f.events.find(
      (e) => e.homeTeam === "Dallas Cowboys" && e.awayTeam === "Arizona Cardinals",
    );
    assert.ok(twin);
    f.events.push({ ...twin, id: "e-twin", providerEventId: "sr-twin" });
    // And a twin of an old Dallas–Seattle meeting would be a meeting too many.
    const recent = await getRecentGames(fakeDb(f), { team: "Dallas Cowboys", limit: 20 });
    assert.equal((recent["games"] as unknown[]).length, 12);
    // Without a standings row the record is derived: still twelve games, 5-7.
    f.records = [];
    const stats = await getTeamStats(fakeDb(f), { team: "Dallas Cowboys" });
    assert.deepEqual(
      [asRec(stats["derivedRecord"])["wins"], asRec(stats["derivedRecord"])["losses"]],
      [5, 7],
    );
    assert.equal(asRec(stats["derivedRecord"])["gamesCounted"], 12);
    const out = await analyzeMarket(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      undefined,
      { depthChart },
    );
    // No standings row: nothing is stated, rather than something derived loosely.
    const s = out["snapshot"] as GameSnapshot;
    assert.equal(s.away.record, null);
    assert.equal(s.away.differential, null);
    assert.ok(s.warnings.some((w) => w.code === "standings_missing"));
  });

  void it("classifies a game with no stated season type by the NFL calendar", () => {
    const at = (iso: string) => ({ startsAt: new Date(iso), seasonType: null });
    assert.equal(seasonKindOf(at("2026-08-16T02:00:00Z"), "nfl"), "preseason");
    assert.equal(seasonKindOf(at("2026-09-04T00:00:00Z"), "nfl"), "preseason");
    assert.equal(seasonKindOf(at("2026-09-10T00:20:00Z"), "nfl"), "regular");
    assert.equal(seasonKindOf(at("2027-01-10T18:00:00Z"), "nfl"), "regular");
    assert.equal(seasonKindOf(at("2027-01-16T21:30:00Z"), "nfl"), "postseason");
    // What the feed states wins over the calendar.
    assert.equal(
      seasonKindOf({ startsAt: new Date("2026-08-16T02:00:00Z"), seasonType: "regular" }, "nfl"),
      "regular",
    );
    assert.equal(
      seasonKindOf({ startsAt: new Date("2026-11-01T18:00:00Z"), seasonType: "preseason" }, "nfl"),
      "preseason",
    );
  });

  void it("uses the standings for get_team_stats too, total and per game", async () => {
    const { f } = dalSeaFixtures();
    const stats = await getTeamStats(fakeDb(f), { team: "Seattle Seahawks" });
    assert.deepEqual(stats["pointDifferential"], {
      pointsFor: 259,
      pointsAgainst: 214,
      total: 45,
      perGame: 4.1,
      games: 11,
      source: "official standings feed",
      text: "+45 points (+4.1 per game over 11 games)",
    });
  });
});

void describe("line movement direction is computed", () => {
  void it("72.0% to 69.7% for SEA is a move toward DAL", () => {
    const d = movementDirection(7200, 6970, { home: "SEA", away: "DAL" });
    assert.equal(d.label, "moved toward DAL");
    assert.equal(d.toward, "away");
    assert.equal(d.points, 2.3);
    assert.equal(
      movementDirection(6970, 7200, { home: "SEA", away: "DAL" }).label,
      "moved toward SEA",
    );
    assert.equal(
      movementDirection(7200, 7200, { home: "SEA", away: "DAL" }).label,
      "has not moved",
    );
  });

  void it("puts the label into the line text, whichever side is analysed", async () => {
    const { f, target } = dalSeaFixtures();
    const names = { home: "Seattle Seahawks", away: "Dallas Cowboys" };
    const obs = f.lines[target.providerEventId] ?? [];
    for (const side of ["home", "away"] as const) {
      const h = lineHistory(obs, side, names, [], DAL_SEA_NOW.getTime());
      assert.ok(h);
      assert.equal(h.direction.label, "moved toward Dallas Cowboys");
      assert.match(h.text, /The line has moved toward Dallas Cowboys\./);
    }
    const { brief, snapshot } = await analyzeDalSea();
    assert.match(brief.snapshot.lineMovement, /72\.0% when first recorded .* 69\.7% now/);
    assert.match(brief.snapshot.lineMovement, /The line has moved toward Dallas Cowboys\./);
    assert.equal(snapshot.line?.toward, "away");
    assert.equal(snapshot.line.label, "moved toward Dallas Cowboys");
  });
});

void describe("roster validation", () => {
  void it("drops a player from another team's roster and logs a warning", async () => {
    const { f, target } = dalSeaFixtures();
    // A.J. Brown is on Philadelphia's roster; a stale injury row lists him for Seattle.
    f.injuries.push({ team: "SEA", playerId: "p-ajbrown", status: "questionable" });
    const logged: SnapshotWarning[] = [];
    const out = await analyzeMarket(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      undefined,
      { depthChart, onValidationWarning: (w) => logged.push(w) },
    );
    const snapshot = out["snapshot"] as GameSnapshot;
    const brief = out["brief"] as MatchupBrief;
    assert.deepEqual(
      snapshot.home.injuries.map((i) => i.player),
      ["Abraham Lucas", "Jarran Reed"],
    );
    assert.doesNotMatch(JSON.stringify(brief), /Brown/);
    assert.doesNotMatch(JSON.stringify(out["snapshot"]), /A\.J\. Brown/);
    const warning = logged.find((w) => w.code === "player_not_on_roster");
    assert.ok(warning, "a validation warning is logged");
    assert.equal(warning.team, "Seattle Seahawks");
    assert.equal(warning.player, "A.J. Brown");
    assert.ok(snapshot.warnings.some((w) => w.code === "player_not_on_roster"));

    // The direct injury read drops him too.
    const direct: SnapshotWarning[] = [];
    const report = await getPlayerInjuryStatus(
      fakeDb(f),
      { team: "Seattle Seahawks" },
      { onValidationWarning: (w) => direct.push(w) },
    );
    assert.doesNotMatch(JSON.stringify(report["openInjuries"]), /Brown/);
    assert.equal(report["droppedByRosterCheck"], 1);
    assert.equal(direct.length, 1);
  });

  void it("trusts a live roster over the stored one, in both directions", async () => {
    const { f, target } = dalSeaFixtures();
    f.injuries.push({ team: "SEA", playerId: "p-ajbrown", status: "questionable" });
    const live: Record<string, string[]> = {
      // Brown was traded to Seattle this morning; Reed was released.
      SEA: ["Sam Darnold", "Jalen Milroe", "Abraham Lucas", "AJ Brown"],
      DAL: ["Dak Prescott", "Sam Howell", "Jake Ferguson"],
    };
    const out = await analyzeMarket(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      undefined,
      { depthChart, roster: (code) => Promise.resolve(live[code] ?? null) },
    );
    const snapshot = out["snapshot"] as GameSnapshot;
    assert.deepEqual(snapshot.home.injuries.map((i) => i.player).sort(), [
      "A.J. Brown",
      "Abraham Lucas",
    ]);
    assert.equal(snapshot.home.rosterSource, "live roster");
  });

  void it("does not name a starting quarterback who is not on the roster", async () => {
    const { f, target } = dalSeaFixtures();
    const logged: SnapshotWarning[] = [];
    const out = await analyzeMarket(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      undefined,
      // A depth chart naming a quarterback from another team.
      {
        depthChart: (code) =>
          Promise.resolve(code === "SEA" ? ["Drake Maye", "Sam Darnold"] : ["Dak Prescott"]),
        onValidationWarning: (w) => logged.push(w),
      },
    );
    const snapshot = out["snapshot"] as GameSnapshot;
    const brief = out["brief"] as MatchupBrief;
    assert.equal(snapshot.home.quarterback?.starter, "Sam Darnold");
    assert.doesNotMatch(brief.keyFactors.quarterbacks.text, /Maye/);
    assert.doesNotMatch(JSON.stringify(snapshot), /Maye/);
    assert.ok(logged.some((w) => w.code === "player_not_on_roster" && w.player === "Drake Maye"));
  });

  void it("withholds an injury report it cannot check, and says so", async () => {
    const { f, target } = dalSeaFixtures();
    f.players = f.players.filter((p) => p.teamId !== team("DAL").id);
    const out = await analyzeMarket(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      undefined,
      { depthChart },
    );
    const snapshot = out["snapshot"] as GameSnapshot;
    const brief = out["brief"] as MatchupBrief;
    assert.deepEqual(snapshot.away.injuries, []);
    assert.equal(snapshot.away.injuryReport, "withheld");
    assert.ok(snapshot.warnings.some((w) => w.code === "roster_unavailable"));
    assert.match(brief.keyFactors.injuries.text, /Dallas Cowboys: injury report withheld/);
    assert.doesNotMatch(brief.keyFactors.injuries.text, /Ferguson/);
  });
});

void describe("the slate and the live roster read", () => {
  void it("the slate counts the injuries the snapshot shows, not the stored rows", async () => {
    const { f, target } = dalSeaFixtures();
    f.injuries.push({ team: "SEA", playerId: "p-ajbrown", status: "questionable" });
    const out = await analyzeMarket(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      undefined,
      { depthChart, onValidationWarning: () => undefined },
    );
    const slate = slateAnalysisFrom(out);
    assert.ok(slate);
    assert.equal(
      slate.injuryCount,
      3,
      "two for Seattle, one for Dallas; the dropped row is not counted",
    );
    assert.equal(slate.recordsKnown, true);
    // Under the market consensus the estimator's own inputs are not in the output at all.
    assert.equal(out["inputs"], undefined);
  });

  void it("reads every group of ESPN's roster page", () => {
    assert.equal(
      rosterUrl("LA"),
      "https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/lar/roster",
    );
    assert.equal(rosterUrl("../x"), null);
    assert.deepEqual(
      parseRosterNames({
        athletes: [
          {
            position: "offense",
            items: [{ displayName: "Sam Darnold" }, { fullName: "AJ Barner" }],
          },
          { position: "injuredReserveOrOut", items: [{ displayName: " Drew Lock " }, { id: "1" }] },
          { position: "practiceSquad", items: [] },
          "noise",
        ],
      }),
      ["Sam Darnold", "AJ Barner", "Drew Lock"],
    );
    assert.deepEqual(parseRosterNames({ athletes: "x" }), []);
  });

  void it("a failed roster read answers null and is not retried at once", async () => {
    let calls = 0;
    const read = productionRosters(() => {
      calls += 1;
      return Promise.reject(new Error("down"));
    });
    assert.equal(await read("SEA"), null);
    assert.equal(await read("SEA"), null);
    assert.equal(calls, 1);
  });
});

void describe("consistency check before output", () => {
  const facts = async (): Promise<GameFacts> => factsOf((await analyzeDalSea()).snapshot);

  void it("passes two outputs built from one snapshot", async () => {
    const a = await facts();
    const pub = await publishConsistent({
      first: { brief: a, dossier: a },
      read: (v) => [
        { name: "brief", facts: v.brief },
        { name: "dossier", facts: v.dossier },
      ],
      regenerate: () => Promise.reject(new Error("not needed")),
    });
    assert.ok(pub.status === "ok");
    assert.equal(pub.regenerated, false);
  });

  void it("regenerates from the snapshot when two outputs disagree", async () => {
    const good = await facts();
    const stale: GameFacts = {
      ...good,
      away: { ...good.away, differential: { total: 69, perGame: 4.3, games: 16 } },
    };
    const seen: string[] = [];
    const pub = await publishConsistent({
      first: { brief: stale, dossier: good },
      read: (v) => [
        { name: "brief", facts: v.brief },
        { name: "dossier", facts: v.dossier },
      ],
      regenerate: () => Promise.resolve({ brief: good, dossier: good }),
      onMismatch: (m) => seen.push(...m.map((x) => x.field)),
    });
    assert.ok(pub.status === "ok");
    assert.equal(pub.regenerated, true);
    assert.deepEqual(seen, ["away.differential"]);
  });

  void it("blocks output when the disagreement survives a regeneration", async () => {
    const good = await facts();
    const wrong: GameFacts = { ...good, lineDirection: "home" };
    const pub = await publishConsistent({
      first: { brief: wrong, dossier: good },
      read: (v) => [
        { name: "brief", facts: v.brief },
        { name: "dossier", facts: v.dossier },
      ],
      regenerate: () => Promise.resolve({ brief: wrong, dossier: good }),
    });
    assert.ok(pub.status === "blocked");
    assert.deepEqual(
      pub.mismatches.map((m) => m.field),
      ["lineDirection"],
    );
  });

  void it("names every structured field that differs", async () => {
    const a = await facts();
    const b: GameFacts = {
      ...a,
      home: { ...a.home, record: "7-4", startingQuarterback: "Drew Lock" },
      headToHead: a.headToHead && { ...a.headToHead, meetings: a.headToHead.meetings + 1 },
      lineDirection: "home",
    };
    assert.deepEqual(
      compareFacts(a, b).map((m) => m.field),
      ["home.record", "home.startingQuarterback", "headToHead", "lineDirection"],
    );
    assert.deepEqual(
      compareFacts(a, null).map((m) => m.field),
      ["facts"],
    );
  });

  void it("the dossier refuses to publish a brief that disagrees with its snapshot", async () => {
    const { f, target } = dalSeaFixtures();
    let runs = 0;
    const blocked = await researchFurther(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      {
        depthChart,
        readVenues: () => Promise.reject(new Error("venues not read in this test")),
        // A brief from an earlier read (a cache, another process) with the old figure.
        analyze: async (...args) => {
          runs += 1;
          const out = await analyzeMarket(...args);
          const brief = out["brief"] as MatchupBrief;
          return {
            ...out,
            brief: {
              ...brief,
              facts: brief.facts && {
                ...brief.facts,
                away: { ...brief.facts.away, differential: { total: 69, perGame: 4.3, games: 16 } },
              },
            },
          };
        },
      },
    );
    assert.equal(blocked["status"], "unavailable");
    assert.equal(blocked["code"], "inconsistent_outputs");
    assert.equal(runs, 2, "regenerated once before failing closed");
    assert.equal(blocked["brief"], undefined);
    assert.equal(blocked["questions"], undefined);
    assert.deepEqual(
      (blocked["mismatches"] as { field: string }[]).map((m) => m.field),
      ["away.differential"],
    );
  });

  void it("the dossier refuses a brief whose text does not carry the snapshot's facts", async () => {
    const { f, target } = dalSeaFixtures();
    const blocked = await researchFurther(
      fakeDb(f),
      { providerEventId: target.providerEventId, outcomeIndex: 0 },
      DAL_SEA_NOW,
      {
        depthChart,
        readVenues: () => Promise.reject(new Error("venues not read in this test")),
        analyze: async (...args) => {
          const out = await analyzeMarket(...args);
          const brief = out["brief"] as MatchupBrief;
          return {
            ...out,
            brief: {
              ...brief,
              snapshot: {
                ...brief.snapshot,
                lineMovement: brief.snapshot.lineMovement.replace(
                  "toward Dallas Cowboys",
                  "toward Seattle Seahawks",
                ),
              },
            },
          };
        },
      },
    );
    assert.equal(blocked["status"], "unavailable");
    assert.deepEqual(
      (blocked["mismatches"] as { field: string }[]).map((m) => m.field),
      ["brief.lineMovement"],
    );
  });
});

void describe("regression on the reported weeks (fixtures)", () => {
  // Final scores as the public slate showed them on 2026-12-07; standings,
  // rosters and injury rows are built for the test.
  const week = () => {
    // A sportsbook line, so the market consensus has a number to serve.
    const book = { homeWinProbabilityBps: 5500 };
    const events = [
      // August rows without a season type, one per team in the regression games.
      game("TB", "CAR", "2026-08-15T23:00:00Z", [3, 30]),
      game("LA", "KC", "2026-08-22T00:00:00Z", [27, 6]),
      game("NE", "BUF", "2026-08-21T23:00:00Z", [35, 0]),
      game("ARI", "PHI", "2026-08-14T23:30:00Z", [0, 31]),
      game("PIT", "HOU", "2026-08-28T00:00:00Z", [28, 3]),
      game("DEN", "MIA", "2026-08-23T23:00:00Z", [3, 24]),
      game("CAR", "TB", "2026-12-01T01:15:00Z", [38, 20], book),
      game("KC", "LA", "2026-12-04T01:15:00Z", [17, 10], book),
      game("PHI", "ARI", "2026-12-06T21:05:00Z", [38, 39], book),
      game("MIA", "DEN", "2026-12-06T21:05:00Z", [10, 41], book),
      game("BUF", "NE", "2026-12-06T21:25:00Z", [24, 26], book),
      game("HOU", "PIT", "2026-12-07T01:20:00Z", [10, 13], book),
    ];
    const codes = ["CAR", "TB", "KC", "LA", "PHI", "ARI", "MIA", "DEN", "BUF", "NE", "HOU", "PIT"];
    return {
      events,
      regular: events.slice(6),
      f: {
        events,
        records: codes.map((c, n) => standing(c, 7, 5, 280 + n, 260)),
        players: [
          ...codes.map((c) => player(c, `${c} Quarterback`, "QB")),
          player("CLE", "Myles Garrett", "DE"),
          player("PHI", "A.J. Brown", "WR"),
          player("DAL", "Joe Milton III", "QB"),
          player(null, "Kirk Cousins", "QB"),
          player("LA", "Rams Tackle", "OT"),
          player("NE", "Patriots Guard", "G"),
        ],
        injuries: [
          // The four errors from earlier reports, as stale rows.
          { team: "LA", playerId: "p-mylesgarrett", status: "out" },
          { team: "NE", playerId: "p-ajbrown", status: "questionable" },
          { team: "LA", playerId: "p-ramstackle", status: "out" },
          { team: "NE", playerId: "p-patriotsguard", status: "doubtful" },
        ],
        lines: {},
      },
    };
  };

  void it("no preseason game, no player from another roster, in any of the six games", async () => {
    const w = week();
    // Stale depth charts naming quarterbacks who are on other rosters.
    const depth = (code: string): Promise<string[] | null> =>
      Promise.resolve(
        code === "PHI"
          ? ["Joe Milton III", "PHI Quarterback"]
          : code === "LA"
            ? ["Kirk Cousins", "LA Quarterback"]
            : [`${code} Quarterback`],
      );
    for (const e of w.regular) {
      const logged: SnapshotWarning[] = [];
      const out = await analyzeMarket(
        fakeDb(w.f),
        { providerEventId: e.providerEventId, outcomeIndex: 0 },
        // Two hours before each kickoff.
        new Date(e.startsAt.getTime() - 2 * 3_600_000),
        undefined,
        { depthChart: depth, onValidationWarning: (x) => logged.push(x) },
      );
      // The games are final in the fixtures; the analysis still answers.
      assert.equal(out["status"], "ok", `${e.awayTeam} at ${e.homeTeam}`);
      const s = out["snapshot"] as GameSnapshot;
      const text = JSON.stringify({ brief: out["brief"], snapshot: s });
      for (const wrong of ["Myles Garrett", "A.J. Brown", "Joe Milton", "Kirk Cousins"]) {
        assert.ok(!text.includes(wrong), `${wrong} in ${e.awayTeam} at ${e.homeTeam}`);
      }
      assert.doesNotMatch(text, /Aug \d+, 2026/);
      assert.equal(s.seasonKind, "regular");
      for (const side of [s.home, s.away]) {
        assert.equal(side.differential?.games, 12);
        assert.deepEqual(side.form, [], "the August game is not form");
        assert.equal(side.quarterback?.starter, `${side.code ?? ""} Quarterback`);
      }
      // Each pair met in August; that game is counted out, not in.
      const fileOnly = headToHeadHistory(
        { code: s.home.code, name: s.home.name },
        { code: s.away.code, name: s.away.name },
        [],
      );
      assert.equal(s.headToHead?.preseasonExcluded, 1);
      assert.equal(s.headToHead.meetings, fileOnly?.meetings);
    }
    // Kansas City at the Rams: Garrett dropped, the Rams' own tackle kept.
    const kcLa = w.regular[1];
    const dropped: SnapshotWarning[] = [];
    const out = await analyzeMarket(
      fakeDb(w.f),
      { providerEventId: kcLa.providerEventId, outcomeIndex: 0 },
      new Date(kcLa.startsAt.getTime() - 2 * 3_600_000),
      undefined,
      { depthChart: depth, onValidationWarning: (x) => dropped.push(x) },
    );
    const s = out["snapshot"] as GameSnapshot;
    assert.deepEqual(
      s.home.injuries.map((i) => i.player),
      ["Rams Tackle"],
    );
    assert.deepEqual(
      dropped
        .filter((x) => x.code === "player_not_on_roster")
        .map((x) => x.player)
        .sort(),
      ["Kirk Cousins", "Myles Garrett"],
    );
    // The output counts them and does not name them.
    assert.deepEqual(
      s.warnings.map((x) => x.detail),
      ["2 listed players were not on the roster of Los Angeles Rams and are not shown."],
    );
  });
});

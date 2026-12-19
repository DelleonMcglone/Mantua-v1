import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  nflStandings,
  type TeamStanding,
  type TiebreakGame,
  type TiebreakNote,
  type TiebreakTeam,
} from "./nfl-tiebreak.ts";

const DIR = join(import.meta.dirname, "fixtures");
const SEASONS = ["2020", "2021", "2022", "2023", "2024", "2025"];
const ESPN_CODE: Readonly<Record<string, string>> = { LA: "LAR", WAS: "WSH" };

function rows(file: string): Record<string, string>[] {
  const [head, ...lines] = readFileSync(join(DIR, file), "utf8").trim().split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  return lines.map((line) => {
    const cells = line.split(",").map((c) => c.replaceAll('"', ""));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
  });
}

const REFERENCE = rows("nfl-final-standings-2020-2025.nflseedr.csv");
const OFFICIAL = rows("nfl-official-seeds-2020-2025.espn.csv");
const GAMES = rows("nfl-regular-season-games-2020-2025.csv");

function seasonInput(season: string): { teams: TiebreakTeam[]; games: TiebreakGame[] } {
  return {
    teams: REFERENCE.filter((r) => r["season"] === season).map((r) => ({
      id: r["team"],
      conference: r["conf"],
      division: r["division"],
    })),
    games: GAMES.filter((g) => g["season"] === season).map((g) => ({
      home: g["home_team"],
      away: g["away_team"],
      homeScore: Number(g["home_score"]),
      awayScore: Number(g["away_score"]),
    })),
  };
}

const byId = (st: readonly TeamStanding[]) => new Map(st.map((s) => [s.id, s]));

/** nflseedR's label for a step, e.g. "Conference Win PCT (3)". */
function label(note: TiebreakNote | null, scope: "division" | "conference"): string {
  if (!note) return "NA";
  if (note.step === "division_tiebreaker") return "Division Tiebreaker";
  const name: Partial<Record<TiebreakNote["step"], string>> = {
    head_to_head: scope === "division" ? "Head-To-Head Win PCT" : "Head-To-Head Sweep",
    head_to_head_sweep: "Head-To-Head Sweep",
    division_record: "Division Win PCT",
    common_games: "Common Games Win PCT",
    conference_record: "Conference Win PCT",
    strength_of_victory: "SOV",
    strength_of_schedule: "SOS",
  };
  return `${name[note.step] ?? note.step} (${String(note.clubs)})`;
}

void test("matches the official final seeds for every team, 2020 to 2025", () => {
  let checked = 0;
  for (const season of SEASONS) {
    const { teams, games } = seasonInput(season);
    const st = byId(nflStandings(teams, games));
    for (const o of OFFICIAL.filter((r) => r["season"] === season)) {
      const id = Object.entries(ESPN_CODE).find(([, espn]) => espn === o["team"])?.[0] ?? o["team"];
      const s = st.get(id);
      assert.ok(s, `${season} ${id}`);
      assert.equal(s.conferenceRank, Number(o["seed"]), `${season} ${id} seed`);
      assert.deepEqual(
        [s.wins, s.losses, s.ties],
        [Number(o["wins"]), Number(o["losses"]), Number(o["ties"])],
      );
      checked += 1;
    }
  }
  assert.equal(checked, 192);
});

void test("matches nflseedR: division rank, the four percentages, and each recorded tiebreak step", () => {
  let labelled = 0;
  for (const season of SEASONS) {
    const { teams, games } = seasonInput(season);
    const st = byId(nflStandings(teams, games));
    for (const r of REFERENCE.filter((x) => x["season"] === season)) {
      const s = st.get(r["team"]);
      assert.ok(s);
      const at = `${season} ${r["team"]}`;
      assert.equal(s.divisionRank, Number(r["div_rank"]), `${at} division rank`);
      assert.equal(s.conferenceRank, Number(r["conf_rank"]), `${at} conference rank`);
      const close = (mine: number | null, theirs: string, what: string) => {
        assert.ok(mine !== null && Math.abs(mine - Number(theirs)) < 1e-9, `${at} ${what}`);
      };
      close(s.winPct, r["win_pct"], "win pct");
      close(s.divisionPct, r["div_pct"], "division pct");
      close(s.conferencePct, r["conf_pct"], "conference pct");
      close(s.strengthOfVictory, r["sov"], "strength of victory");
      close(s.strengthOfSchedule, r["sos"], "strength of schedule");
      assert.equal(s.pointsFor - s.pointsAgainst, Number(r["pd"]), `${at} point difference`);
      // nflseedR labels only some clubs of a tie; where it does, the step must be the same
      if (r["div_tie_broken_by"] !== "NA") {
        assert.equal(
          label(s.divisionTiebreak, "division"),
          r["div_tie_broken_by"],
          `${at} division step`,
        );
        labelled += 1;
      }
      if (r["conf_tie_broken_by"] !== "NA") {
        assert.equal(
          label(s.conferenceTiebreak, "conference"),
          r["conf_tie_broken_by"],
          `${at} conference step`,
        );
        labelled += 1;
      }
    }
  }
  assert.equal(labelled, 99);
});

void test("no tie in the six seasons was left unresolved", () => {
  for (const season of SEASONS) {
    const { teams, games } = seasonInput(season);
    for (const s of nflStandings(teams, games)) {
      assert.notEqual(s.divisionTiebreak?.step, "unresolved");
      assert.notEqual(s.conferenceTiebreak?.step, "unresolved");
    }
  }
});

void test("hypothetical results: every changed game still gives a complete, consistent ranking", () => {
  const { teams, games } = seasonInput("2023");
  // flip the winner of every 16th game, one at a time
  for (let i = 0; i < games.length; i += 16) {
    const g = games[i];
    const flipped = games.map((x, j) =>
      j === i ? { ...x, homeScore: g.awayScore, awayScore: g.homeScore } : x,
    );
    const st = nflStandings(teams, flipped);
    for (const conf of ["AFC", "NFC"]) {
      const c = st.filter((s) => s.conference === conf);
      assert.deepEqual(
        c.map((s) => s.conferenceRank),
        Array.from({ length: 16 }, (_, k) => k + 1),
      );
      // seeds 1–4 are exactly the division winners
      assert.ok(c.slice(0, 4).every((s) => s.divisionRank === 1));
      assert.ok(c.slice(4).every((s) => s.divisionRank !== 1));
      // a better record never ranks below a worse one within the same group
      for (const group of [c.slice(0, 4), c.slice(4)]) {
        for (let k = 1; k < group.length; k += 1) {
          assert.ok(group[k - 1].winPct >= group[k].winPct - 1e-9);
        }
      }
    }
    for (const division of new Set(st.map((s) => s.division))) {
      const d = st
        .filter((s) => s.division === division)
        .sort((a, b) => a.divisionRank - b.divisionRank);
      assert.deepEqual(
        d.map((s) => s.divisionRank),
        [1, 2, 3, 4],
      );
    }
  }
});

void test("the result does not depend on the order teams or games are given in", () => {
  const { teams, games } = seasonInput("2021");
  const a = byId(nflStandings(teams, games));
  const b = byId(nflStandings([...teams].reverse(), [...games].reverse()));
  for (const [id, s] of a) {
    assert.equal(b.get(id)?.conferenceRank, s.conferenceRank, id);
    assert.equal(b.get(id)?.divisionRank, s.divisionRank, id);
  }
});

/** Two divisions of two in one conference, for hand-built cases. */
const MINI: TiebreakTeam[] = [
  { id: "A", conference: "X", division: "X1" },
  { id: "B", conference: "X", division: "X1" },
  { id: "C", conference: "X", division: "X2" },
  { id: "D", conference: "X", division: "X2" },
];
const game = (home: string, away: string, homeScore: number, awayScore: number): TiebreakGame => ({
  home,
  away,
  homeScore,
  awayScore,
});

void test("division tie: head-to-head decides before anything else", () => {
  // A and B both 2-1; A beat B
  const st = byId(
    nflStandings(MINI, [
      game("A", "B", 20, 10),
      game("A", "C", 20, 10),
      game("D", "A", 20, 10),
      game("B", "C", 20, 10),
      game("B", "D", 20, 10),
    ]),
  );
  assert.equal(st.get("A")?.divisionRank, 1);
  assert.deepEqual(st.get("A")?.divisionTiebreak, { step: "head_to_head", clubs: 2 });
  assert.equal(st.get("B")?.divisionRank, 2);
});

void test("a split head-to-head falls through to the points steps when records are level", () => {
  // A and B split, and beat C and D identically; only points separate them
  const st = byId(
    nflStandings(MINI, [
      game("A", "B", 30, 10),
      game("B", "A", 17, 10),
      game("A", "C", 20, 10),
      game("B", "C", 20, 10),
      game("A", "D", 20, 10),
      game("B", "D", 20, 10),
      game("C", "D", 20, 10),
      game("D", "C", 20, 10),
    ]),
  );
  // A scored 80 and allowed 47; B scored 67 and allowed 60
  assert.equal(st.get("A")?.divisionRank, 1);
  assert.equal(st.get("A")?.divisionTiebreak?.step, "conference_points_rank");
});

void test("a tie nothing can separate is reported as unresolved, not decided", () => {
  // perfectly symmetric: A and B split by the same score and play no one else
  const st = byId(nflStandings(MINI, [game("A", "B", 20, 10), game("B", "A", 20, 10)]));
  assert.equal(st.get("A")?.divisionTiebreak?.step, "unresolved");
  assert.equal(st.get("B")?.divisionTiebreak?.step, "unresolved");
});

/** A and C win their divisions; B and D are runners-up who never meet. */
const WILD: TiebreakTeam[] = [
  ...MINI,
  ...["E", "F", "G", "H"].map((id) => ({ id, conference: "Y", division: "Y1" })),
  ...["I", "J"].map((id) => ({ id, conference: "Y", division: "Y2" })),
];
const WILD_BASE: TiebreakGame[] = [
  game("A", "B", 20, 10),
  game("B", "A", 10, 20),
  game("C", "D", 20, 10),
  game("D", "C", 10, 20),
  // against the common opponents E and F: B is 1-1, D is 2-0
  game("B", "E", 20, 10),
  game("F", "B", 20, 10),
  game("D", "E", 20, 10),
  game("D", "F", 20, 10),
];

void test("wild-card common games: skipped with fewer than four games each", () => {
  // one more game apiece against opponents the other did not play, to level the records
  const st = byId(
    nflStandings(WILD, [...WILD_BASE, game("B", "I", 20, 10), game("J", "D", 20, 10)]),
  );
  const b = st.get("B");
  const d = st.get("D");
  assert.ok(b && d);
  assert.equal(b.winPct, d.winPct);
  assert.equal(b.conferencePct, d.conferencePct);
  assert.ok(b.conferenceTiebreak && d.conferenceTiebreak);
  assert.notEqual(b.conferenceTiebreak.step, "common_games");
  assert.notEqual(d.conferenceTiebreak.step, "common_games");
});

void test("wild-card common games: decide once each club has four", () => {
  // G and H become common too: B 2-2 and D 3-1 against E, F, G, H
  const st = byId(
    nflStandings(WILD, [
      ...WILD_BASE,
      game("B", "G", 20, 10),
      game("H", "B", 20, 10),
      game("D", "G", 20, 10),
      game("H", "D", 20, 10),
      game("B", "I", 20, 10),
      game("J", "D", 20, 10),
    ]),
  );
  const b = st.get("B");
  const d = st.get("D");
  assert.ok(b && d);
  assert.equal(b.winPct, d.winPct);
  assert.deepEqual(d.conferenceTiebreak, { step: "common_games", clubs: 2 });
  assert.ok(d.conferenceRank < b.conferenceRank);
});

void test("rejects a game between teams it was not given", () => {
  assert.throws(() => nflStandings(MINI, [game("A", "Z", 1, 0)]), /unknown teams/);
});

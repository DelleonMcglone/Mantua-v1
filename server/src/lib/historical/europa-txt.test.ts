import assert from "node:assert/strict";
import { test } from "node:test";

import {
  TEAM_BOX_DATASETS,
  checkCompleteness,
  parseDatasetCsv,
  parseFootballTxt,
} from "./team-box.ts";

// Lines in the shape of openfootball's el.txt (read 2026-12-15).
const FILE = [
  "= UEFA Europa League 2024/25",
  "",
  "# Date       Wed Sep 25 2024 - Wed May 21 2025 (238d)",
  "# Matches    5",
  "",
  "▪ League phase",
  "  Wed Sep 25 2024",
  "    18:45  AZ Alkmaar (NED)        v IF Elfsborg (SWE)        3-2 (1-1)",
  "           FK Bodø/Glimt (NOR)     v FC Porto (POR)           3-2 (2-1)",
  "▪ Quarterfinals",
  "  Thu Apr 17",
  "    21:00  Lazio Roma (ITA)        v FK Bodø/Glimt (NOR)      2-3 pen. 3-1 a.e.t. (2-0, 1-0)",
  "           Manchester United (ENG) v Olympique Lyonnais (FRA)  5-4 a.e.t. (2-2, 2-0)",
  "           RB Leipzig (GER)        v Spartak Moskva (RUS)     [cancelled]",
].join("\n");
const LATER = new Date("2026-12-15T00:00:00Z");

void test("Football.TXT: dates, carried times, rounds and every score form", () => {
  const p = parseFootballTxt(FILE, 2024);
  assert.deepEqual(p.rejected, []);
  assert.equal(p.declaredMatches, 5);
  assert.equal(p.skipped, 1);
  assert.equal(p.rows.length, 8);
  const bodo = p.rows.find((r) => r.providerTeamId === "FK Bodø/Glimt (NOR)" && r.isHome);
  assert.ok(bodo);
  assert.equal(bodo.stats["local_kickoff_minutes"], 18 * 60 + 45);
  assert.equal(bodo.seasonType, "regular");
  // Lazio v Bodø: 2-0 at full time, 3-1 after extra time, 2-3 on penalties.
  const lazio = p.rows.find((r) => r.providerTeamId === "Lazio Roma (ITA)");
  assert.ok(lazio);
  assert.equal(lazio.gameStartsAt.toISOString(), "2025-04-17T05:00:00.000Z");
  assert.equal(lazio.seasonType, "postseason");
  assert.equal(lazio.teamScore, 2);
  assert.equal(lazio.opponentScore, 0);
  assert.equal(lazio.stats["half_time_for"], 1);
  assert.equal(lazio.stats["extra_time_for"], 3);
  assert.equal(lazio.stats["extra_time_against"], 1);
  assert.equal(lazio.stats["penalties_for"], 2);
  assert.equal(lazio.stats["penalties_against"], 3);
  assert.equal(lazio.stats["local_kickoff_minutes"], 21 * 60);
  // United v Lyon: 2-2 at full time, 5-4 after extra time, no shootout.
  const united = p.rows.find((r) => r.providerTeamId === "Manchester United (ENG)");
  assert.ok(united);
  assert.equal(united.teamScore, 2);
  assert.equal(united.stats["extra_time_for"], 5);
  assert.equal(united.stats["penalties_for"], null);
  // The cancelled match leaves the season incomplete.
  const c = checkCompleteness(p.rows, 0, TEAM_BOX_DATASETS.uel, 2024, LATER, p.skipped);
  assert.match(c.findings.join(), /1 matches without a score/);
});

void test("group sections restarting their dates stay in the right year", () => {
  const p = parseFootballTxt(
    [
      "▪ Group A",
      "  Thu Oct 22 2020",
      "    18:55  A (SUI) v B (ITA)  1-2 (1-0)",
      "  Thu Dec 10",
      "    21:00  B (ITA) v A (SUI)  3-1",
      "▪ Group B",
      "  Thu Oct 22",
      "    18:55  C (ENG) v D (ESP)  0-0",
      "▪ Final",
      "  Wed May 26",
      "    21:00  B (ITA) v C (ENG)  1-1 (0-0)",
    ].join("\n"),
    2020,
  );
  assert.deepEqual(
    [...new Set(p.rows.map((r) => r.gameStartsAt.toISOString().slice(0, 10)))],
    ["2020-10-22", "2020-12-10", "2021-05-26"],
  );
});

void test("an awarded result is kept and flagged; an unknown score form or a missing match is rejected", () => {
  const p = parseDatasetCsv(
    TEAM_BOX_DATASETS.uel,
    [
      "# Matches    3",
      "  Thu Dec 10 2020",
      "    21:00  Villarreal CF (ESP) v Qarabağ FK (AZE)  3-0    [awarded]",
      "           A (ENG) v B (ESP)  3-0 w/o",
    ].join("\n"),
    2020,
  );
  assert.equal(p.rows.at(0)?.stats["awarded"], 1);
  assert.equal(p.rows.at(0)?.teamScore, 3);
  assert.deepEqual(
    p.rejected.map((r) => r.reason),
    ['score "3-0 w/o" is not a form seen in these files', "header lists 3 matches, the file has 2"],
  );
});

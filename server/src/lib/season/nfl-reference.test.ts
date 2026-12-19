import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * EXP-038 — the committed reference fixtures stay consistent: nflseedR's
 * conference rank equals the official one for every team-season.
 */
const DIR = join(import.meta.dirname, "fixtures");
const ESPN_CODE: Readonly<Record<string, string>> = { LA: "LAR", WAS: "WSH" };

function rows(file: string): Record<string, string>[] {
  const [head, ...lines] = readFileSync(join(DIR, file), "utf8").trim().split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  return lines.map((line) => {
    const cells = line.split(",").map((c) => c.replaceAll('"', ""));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
  });
}

void test("nflseedR conference ranks equal the official final seeds, 2020 to 2025", () => {
  const reference = rows("nfl-final-standings-2020-2025.nflseedr.csv");
  const official = new Map(
    rows("nfl-official-seeds-2020-2025.espn.csv").map((r) => [`${r["season"]}:${r["team"]}`, r]),
  );
  assert.equal(reference.length, 192);
  assert.equal(official.size, 192);
  for (const r of reference) {
    const team = ESPN_CODE[r["team"]] ?? r["team"];
    const o = official.get(`${r["season"]}:${team}`);
    assert.ok(o, `${r["season"]} ${team} has no official row`);
    assert.equal(r["conf_rank"], o["seed"], `${r["season"]} ${team} rank`);
    assert.equal(r["conf"], o["conf"]);
    assert.deepEqual([r["true_wins"], r["losses"], r["ties"]], [o["wins"], o["losses"], o["ties"]]);
  }
});

void test("the games fixture holds every regular-season result", () => {
  const games = rows("nfl-regular-season-games-2020-2025.csv");
  assert.equal(games.length, 1615);
  assert.ok(games.every((g) => g["home_score"] !== "NA" && g["away_score"] !== "NA"));
});

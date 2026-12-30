/**
 * What the cleared NFL reads may touch. Their results go to an AI model
 * whole, so the files and tables they read are held here by name: a new one
 * needs a source whose terms allow it (D-204).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deniedSources } from "../inference-gate/gate.ts";
import { TOOL_SOURCES } from "../inference-gate/provenance.ts";
import { CLEARED_NFL_TOOLS, researchInput } from "./nfl-read.ts";

const source = readFileSync(new URL("./nfl-read.ts", import.meta.url), "utf8");

void test("the reads import only what is known to hold cleared data", () => {
  const imports = [...source.matchAll(/^(?:}|import .*) from "([^"]+)"/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports, [
    "../../db/client.ts",
    "../../db/schema/historical.ts",
    "../../db/schema/odds-games.ts",
    "../../db/schema/odds-snapshots.ts",
    "../home-chat/stadium-weather.ts",
    "../odds/team-map.ts",
    "../season/nfl-tiebreak.ts",
    "../season/playoff-sim-input.ts",
    "../sports/kickoff-context.ts",
    "../sports/known-facts.ts",
    "../sports/nfl-team-words.ts",
    "../sports/polymarket.ts",
    "../sports/prediction-markets.ts",
    "drizzle-orm",
    "zod",
  ]);
  const tables = new Set([...source.matchAll(/\.from\((\w+)\)/g)].map((m) => m[1]));
  assert.deepEqual([...tables].sort(), ["c", "canonicalGames", "g", "t"]);
  assert.match(source, /const c = consensusProbabilities;/);
  assert.match(source, /const g = canonicalGames;/);
  assert.match(source, /const t = teamGameStats;/);
  assert.match(source, /eq\(t\.sourceId, "nflverse"\)/);
  assert.match(source, /eq\(c\.provider, "the-odds-api"\)/);
  assert.doesNotMatch(source, /espnEventId|execute\(|\.query\./);
});

void test("every read is cleared for the model and names its sources", () => {
  for (const { name } of CLEARED_NFL_TOOLS) {
    assert.ok(TOOL_SOURCES[name].includes("nflverse"), name);
    assert.deepEqual(deniedSources(name, "anthropic"), [], name);
  }
});

void test("inputs: a team is needed, and nothing else is accepted", () => {
  assert.throws(() => researchInput.parse({}));
  assert.throws(() => researchInput.parse({ team: "Bears", gameId: "401" }));
});

/** B4: the finder's words, its stand-ins, and that a stand-in for nothing runs nothing. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { nflTeamsNamed } from "../sports/nfl-team-words.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { Handles, ID_FIELDS, notFound } from "./find-contract.ts";
import { toApi } from "./registry.ts";
import { TOOLS } from "./tools.ts";

void test("a team by its name, nickname, city or code", () => {
  for (const w of ["Bears", "the bears", "Chicago Bears", "Chicago", "CHI", " chi "])
    assert.deepEqual(nflTeamsNamed(w), ["CHI"], w);
  assert.deepEqual(nflTeamsNamed("jax"), ["JAC"]);
  assert.deepEqual(nflTeamsNamed("49ers"), ["SF"]);
  assert.deepEqual(nflTeamsNamed("niners"), ["SF"]);
  assert.deepEqual(nflTeamsNamed("New York").sort(), ["NYG", "NYJ"]);
  for (const w of ["", "Lakers", "toString", "constructor", "the"])
    assert.deepEqual(nflTeamsNamed(w), [], w);
});

void test("a stand-in becomes its id in an id field, however deep, and in no other", () => {
  const h = new Handles();
  assert.equal(h.for("game", "CHI", "2026_17_DET_CHI"), "game-1");
  assert.equal(h.for("contract", "CHI", "123"), "contract-1");
  assert.equal(h.for("contract", "DET", "456"), "contract-2");
  assert.equal(h.for("contract", "CHI", "123"), "contract-1");
  assert.deepEqual(
    h.resolve({ add: [{ contractId: "contract-2", size: 5 }], gameId: "game-1", note: "game-1" }),
    { add: [{ contractId: "456", size: 5 }], gameId: "2026_17_DET_CHI", note: "game-1" },
  );
  assert.deepEqual(h.resolve({ previewId: "game-1" }), { previewId: "game-1" });
  assert.deepEqual(h.resolve({ gameId: "game-9" }), { gameId: "game-9" }, "never made");
});

void test("two teams that meet get two stand-ins, as two that do not", () => {
  const h = new Handles();
  assert.equal(h.for("game", "CHI", "2026_17_DET_CHI"), "game-1");
  assert.equal(h.for("game", "DET", "2026_17_DET_CHI"), "game-2");
  assert.equal(h.for("contract", "CHI", null), "contract-1");
  assert.equal(h.for("contract", "DET", null), "contract-2");
});

void test("no tool whose result the model reads whole takes a stand-in", () => {
  for (const t of TOOLS.filter((x) => sourcesOfTool(x.name)?.length === 0))
    for (const field of ID_FIELDS)
      assert.doesNotMatch(JSON.stringify(toApi(t).input_schema), new RegExp(field), t.name);
});

void test("a stand-in for nothing looks the same to the model, and no tool runs on it", () => {
  const h = new Handles();
  assert.equal(h.for("game", "CHI", null), "game-1");
  assert.match(notFound(h.resolve({ gameId: "game-1" }))?.refused ?? "", /not run/);
  h.for("contract", "CHI", null);
  assert.ok(notFound(h.resolve({ add: [{ contractId: "contract-1" }] })), "however deep");
  assert.equal(notFound({ gameId: "2026_17_DET_CHI" }), null);
  assert.equal(notFound(undefined), null);
});

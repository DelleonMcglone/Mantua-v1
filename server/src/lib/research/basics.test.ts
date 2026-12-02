/**
 * Task 030 — the approved list, excerpt limits and the status vocabulary.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { approvedSource, assertApprovedUrl } from "./approved.ts";
import { defaultExcerpt, excerptProblem, sanitize } from "./excerpt.ts";
import { contradicts, statusClass, statusClasses } from "./status.ts";
import { MAX_EXCERPT_WORDS } from "./types.ts";

test("only approved hosts can be fetched; X, NFL.com and aggregators are refused", () => {
  assert.equal(
    assertApprovedUrl("https://site.api.espn.com/apis/site/v2/sports/football/nfl/news").id,
    "espn_site",
  );
  assert.equal(
    assertApprovedUrl("https://api.sportradar.com/nfl/official/trial/v7/en/league/x.json").id,
    "sportradar_nfl",
  );
  for (const url of [
    "https://api.x.com/2/tweets/search/recent",
    "https://www.nfl.com/injuries/",
    "https://newsapi.org/v2/everything",
    "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news",
    "https://api.sportradar.com/editorial/news",
  ])
    assert.throws(() => assertApprovedUrl(url), /not an approved research source/);
  assert.equal(approvedSource("x_api"), null);
  assert.equal(approvedSource("espn_site")?.tier, "established");
  assert.equal(approvedSource("sportradar_nfl")?.tier, "official");
});

test("excerpts are verbatim, short, and checked against the source text", () => {
  const text =
    "Caleb Williams (ankle) was ruled out for Sunday's game against the Packers. Tyson Bagent will start.";
  assert.equal(excerptProblem("Caleb Williams (ankle) was ruled out", text), null);
  assert.match(excerptProblem("Williams will definitely play", text) ?? "", /not in the source/);
  const long = Array.from({ length: 30 }, (_, i) => `w${String(i)}`).join(" ");
  assert.match(excerptProblem(long, long) ?? "", /limit is 20/);
  assert.ok(defaultExcerpt(long).split(" ").length <= MAX_EXCERPT_WORDS);
  assert.equal(
    defaultExcerpt(text),
    "Caleb Williams (ankle) was ruled out for Sunday's game against the Packers.",
  );
});

test("sanitize strips markup, control characters and bounds the length", () => {
  assert.equal(sanitize("<b>Out</b>\u0000 for\n\nweek"), "Out for week");
  assert.ok(sanitize("a ".repeat(2000)).length <= 601);
});

test("status words map to classes, and available contradicts unavailable", () => {
  assert.equal(statusClass("QB ruled out with a concussion"), "out");
  assert.equal(statusClass("placed on injured reserve"), "injured_reserve");
  assert.equal(statusClass("listed as questionable"), "questionable");
  assert.equal(statusClass("is expected to play Sunday"), "available");
  assert.equal(statusClass("Out"), "out");
  assert.equal(statusClass("Without a designation note"), null);
  assert.deepEqual(statusClasses("questionable, but expected to play"), [
    "questionable",
    "available",
  ]);
  assert.ok(contradicts("available", "out"));
  assert.ok(contradicts("doubtful", "available"));
  assert.ok(!contradicts("questionable", "out"));
  assert.ok(!contradicts("out", "injured_reserve"));
});

test("season-ending reads as out (first production run, finding 15)", () => {
  assert.equal(statusClass("suffers season-ending ankle injury"), "out");
});

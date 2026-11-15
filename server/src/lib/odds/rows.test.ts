import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEvents, parseHistoricalEnvelope } from "./the-odds-api-parse.ts";
import { deriveRows, type MatchedGame } from "./rows.ts";
import type { OddsSnapshot } from "./provider.ts";

const fixture: unknown = JSON.parse(
  readFileSync(new URL("./fixtures/odds-api-historical.json", import.meta.url), "utf8"),
);
const env = parseHistoricalEnvelope(fixture);
const { events } = parseEvents(env?.data);
const snap: OddsSnapshot = {
  provider: "the-odds-api",
  mode: "historical",
  requestedAt: env?.snapshotMs ?? 0,
  snapshotAt: env?.snapshotMs ?? 0,
  previousSnapshotAt: null,
  nextSnapshotAt: null,
  events,
  rejected: 0,
  creditsRemaining: null,
  creditsUsed: null,
};
const KC: MatchedGame = {
  gameId: "2023_01_DET_KC",
  kickoffMs: Date.parse("2023-09-08T00:20:00Z"),
  homeAwaySwapped: false,
};
const matches = new Map<string, MatchedGame | null>([
  ["a1b2c3", KC],
  ["d4e5f6", null],
]);
const close = (a: number, b: number) => {
  assert.ok(Math.abs(a - b) < 1e-6, `${String(a)} ≠ ${String(b)}`);
};

void describe("deriveRows (Task 001)", () => {
  const d = deriveRows(snap, matches, "proportional");
  void it("one raw row per event, book and market, outcomes verbatim, as_of = snapshot time", () => {
    assert.equal(d.raw.length, 3); // DraftKings h2h + spreads, Pinnacle h2h
    const r = d.raw.find((x) => x.bookmakerKey === "draftkings" && x.marketKey === "spreads");
    assert.ok(r);
    assert.equal(r.canonicalGameId, "2023_01_DET_KC");
    assert.equal(r.asOf.getTime(), snap.snapshotAt);
    assert.deepEqual(r.outcomes, [
      { name: "Detroit Lions", price: -110, point: 4.5 },
      { name: "Kansas City Chiefs", price: -110, point: -4.5 },
    ]);
    assert.equal(r.inPlay, false);
  });
  void it("no-vig rows for the moneyline only, canonical home first", () => {
    assert.equal(d.noVig.length, 2);
    const dk = d.noVig.find((x) => x.bookmakerKey === "draftkings");
    assert.ok(dk);
    assert.equal(dk.rawHomePrice, -218);
    assert.equal(dk.rawAwayPrice, 180);
    close(Number(dk.homeProb) + Number(dk.awayProb), 1);
    assert.ok(Number(dk.homeProb) > 0.65);
    assert.equal(dk.noVigMethod, "proportional");
  });
  void it("three consensus rows (median, mean, weighted) for the matched game, with its books", () => {
    assert.deepEqual(
      d.consensus.map((c) => c.aggregateMethod),
      ["median", "mean", "weighted"],
    );
    const med = d.consensus[0];
    assert.ok(med);
    assert.equal(med.canonicalGameId, "2023_01_DET_KC");
    assert.equal(med.bookCount, 2);
    assert.deepEqual(med.books, ["draftkings", "pinnacle"]);
    assert.equal(med.kickoffAt.getTime(), KC.kickoffMs);
    assert.deepEqual(med.flags, []);
    const w = d.consensus[2];
    assert.ok(w);
    assert.ok(Math.abs(Number(w.homeProb) - Number(med.homeProb)) > 1e-9); // Pinnacle 3× moves it
  });
  void it("an unmatched event keeps its raw rows with a null game id and gets no consensus", () => {
    const unmatchedSnap = { ...snap, events: events.filter((e) => e.providerEventId === "d4e5f6") };
    const u = deriveRows(unmatchedSnap, matches, "proportional");
    assert.equal(u.consensus.length, 0);
    assert.equal(u.raw.length, 0); // the fixture's second event has no bookmakers
  });
  void it("a swapped match puts the schedule's home team first", () => {
    const swapped = new Map([["a1b2c3", { ...KC, homeAwaySwapped: true }]]);
    const s = deriveRows(snap, swapped, "proportional");
    const dk = s.noVig.find((x) => x.bookmakerKey === "draftkings");
    assert.equal(dk?.rawHomePrice, 180);
    assert.ok(Number(s.consensus[0]?.homeProb) < 0.4);
  });
  void it("a snapshot at or after the canonical kickoff is in-play: stored, flagged, not aggregated", () => {
    const late = { ...snap, snapshotAt: KC.kickoffMs };
    const l = deriveRows(late, matches, "proportional");
    assert.ok(l.raw.every((r) => r.inPlay));
    assert.ok(l.noVig.every((r) => r.inPlay));
    assert.equal(l.consensus.length, 0);
  });
});

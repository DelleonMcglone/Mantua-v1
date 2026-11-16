import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEvents, parseHistoricalEnvelope } from "./the-odds-api-parse.ts";

const fixture: unknown = JSON.parse(
  readFileSync(new URL("./fixtures/odds-api-historical.json", import.meta.url), "utf8"),
);

void describe("parseHistoricalEnvelope (Task 001)", () => {
  void it("reads the snapshot time and its neighbours", () => {
    const env = parseHistoricalEnvelope(fixture);
    assert.ok(env);
    assert.equal(env.snapshotMs, Date.parse("2023-09-06T23:55:00Z"));
    assert.equal(env.previousMs, Date.parse("2023-09-06T23:50:00Z"));
    assert.equal(env.nextMs, Date.parse("2023-09-07T00:00:00Z"));
    assert.ok(Array.isArray(env.data));
  });
  void it("is null when the envelope is not one", () => {
    assert.equal(parseHistoricalEnvelope([]), null);
    assert.equal(parseHistoricalEnvelope({ data: [] }), null);
  });
});

void describe("parseEvents", () => {
  const env = parseHistoricalEnvelope(fixture);
  const { events, rejected } = parseEvents(env?.data);
  void it("keeps well-formed events, bookmakers and markets with typed fields", () => {
    assert.equal(events.length, 2);
    const e = events[0];
    assert.ok(e);
    assert.equal(e.providerEventId, "a1b2c3");
    assert.equal(e.homeTeamName, "Kansas City Chiefs");
    assert.equal(e.commenceMs, Date.parse("2023-09-08T00:20:00Z"));
    assert.deepEqual(
      e.bookmakers.map((b) => b.key),
      ["draftkings", "pinnacle"],
    );
    const dk = e.bookmakers[0];
    assert.ok(dk);
    assert.equal(dk.lastUpdateMs, Date.parse("2023-09-06T23:54:10Z"));
    assert.deepEqual(
      dk.markets.map((m) => m.key),
      ["h2h", "spreads"],
    );
    assert.deepEqual(dk.markets[1]?.outcomes[0], {
      name: "Detroit Lions",
      price: -110,
      point: 4.5,
    });
  });
  void it("counts what it rejects instead of dropping it silently", () => {
    // one event without teams, one bookmaker whose only market has an unusable price
    assert.equal(rejected, 2);
  });
  void it("an event with no bookmakers is still an event", () => {
    assert.equal(events[1]?.bookmakers.length, 0);
  });
  void it("an event the provider lists twice in one response is kept once, the copy counted", () => {
    const data = env?.data as unknown[];
    const dup = parseEvents([...data, data[0]]);
    assert.equal(dup.events.length, 2);
    assert.equal(dup.rejected, rejected + 1);
    assert.deepEqual(
      dup.events.map((e) => e.providerEventId),
      ["a1b2c3", "d4e5f6"],
    );
  });
  void it("a non-array payload yields nothing, all rejected", () => {
    assert.deepEqual(parseEvents({ nope: 1 }), { events: [], rejected: 1 });
  });
});

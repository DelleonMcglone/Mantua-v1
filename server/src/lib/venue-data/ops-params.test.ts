import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseAsOf, parseDay, parseId, parseTake } from "./ops-params.ts";

const NOW = Date.parse("2026-11-22T15:30:00Z");

void describe("operator route parameters (Task 012)", () => {
  void it("asOf: ISO or unix ms; default now; garbage refused", () => {
    assert.deepEqual(parseAsOf("2026-11-22T17:00:00Z", NOW), {
      ok: true,
      value: Date.parse("2026-11-22T17:00:00Z"),
    });
    assert.deepEqual(parseAsOf("1795370400000", NOW), { ok: true, value: 1_795_370_400_000 });
    assert.deepEqual(parseAsOf(undefined, NOW), { ok: true, value: NOW });
    assert.equal(parseAsOf("yesterday", NOW).ok, false);
  });
  void it("ids: letters, digits, _ and - only", () => {
    assert.equal(parseId("2026_11_MIA_BUF", "gameId").ok, true);
    assert.equal(parseId("x'; drop table", "gameId").ok, false);
    assert.equal(parseId(undefined, "gameId").ok, false);
  });
  void it("take: buy or sell, positive size", () => {
    assert.deepEqual(parseTake({ side: "buy", size: "15" }), {
      ok: true,
      value: { side: "buy", size: 15 },
    });
    assert.equal(parseTake({ side: "short", size: "1" }).ok, false);
    assert.equal(parseTake({ side: "sell", size: "0" }).ok, false);
  });
  void it("day: YYYY-MM-DD in UTC, default today", () => {
    assert.deepEqual(parseDay("2026-11-22", NOW), { ok: true, value: Date.UTC(2026, 10, 22) });
    assert.deepEqual(parseDay(undefined, NOW), { ok: true, value: Date.UTC(2026, 10, 22) });
    assert.equal(parseDay("22/11/2026", NOW).ok, false);
  });
});

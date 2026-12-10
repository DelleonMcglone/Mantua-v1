/**
 * Task 115 — the pure half of the season read: one provider's plays per
 * game, and the season window.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { oneProviderPerGame, seasonWindow } from "./season-read.ts";

void describe("oneProviderPerGame", () => {
  void it("keeps the provider with the most scoring plays for each game", () => {
    const p = (eventId: string, provider: string, sequence: number) => ({
      eventId,
      provider,
      sequence,
      period: 1,
      homeScore: 7,
      awayScore: 0,
    });
    const out = oneProviderPerGame([
      p("a", "espn", 1),
      p("a", "sr", 9),
      p("a", "espn", 2),
      p("b", "sr", 5),
    ]);
    assert.deepEqual(
      out.get("a")?.map((x) => x.sequence),
      [1, 2],
    );
    assert.deepEqual(
      out.get("b")?.map((x) => x.sequence),
      [5],
    );
    assert.equal(Object.hasOwn(out.get("a")?.[0] ?? {}, "provider"), false);
  });
});

void describe("seasonWindow", () => {
  void it("runs March to March, like seasonYearOf", () => {
    const w = seasonWindow(2026);
    assert.equal(w.from.toISOString(), "2026-03-01T00:00:00.000Z");
    assert.equal(w.to.toISOString(), "2027-03-01T00:00:00.000Z");
  });
});

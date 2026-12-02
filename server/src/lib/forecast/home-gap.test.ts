import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "./fixture.ts";
import { homeGapReport, homeViews } from "./home-gap.ts";

const t = (iso: string) => new Date(iso);

void describe("homeViews (Task 081)", () => {
  void it("turns every scoreable record to the home perspective and keeps the latest pregame view per game", () => {
    const views = homeViews([
      // Away-side row: 40% away, book 35% away, away lost → home 60%, book 65%, home won.
      rec({
        id: "a",
        providerEventId: "g1",
        outcomeIndex: 1,
        agentBps: 4000,
        referenceBookBps: 3500,
        outcome: 0,
        createdAt: t("2026-11-01T10:00:00Z"),
      }),
      // Later home-side row for the same game wins.
      rec({
        id: "b",
        providerEventId: "g1",
        outcomeIndex: 0,
        agentBps: 5500,
        referenceBookBps: 6500,
        outcome: 1,
        createdAt: t("2026-11-01T12:00:00Z"),
      }),
      // After kickoff: excluded.
      rec({
        id: "c",
        providerEventId: "g1",
        outcomeIndex: 0,
        agentBps: 9000,
        outcome: 1,
        afterKickoff: true,
        createdAt: t("2026-11-01T20:00:00Z"),
      }),
      // Unsettled: excluded.
      rec({ id: "d", providerEventId: "g2", outcomeIndex: 0, agentBps: 5000, outcome: null }),
    ]);
    assert.equal(views.length, 1);
    assert.deepEqual(
      { a: views[0]?.agentHomeBps, b: views[0]?.bookHomeBps, w: views[0]?.homeWon },
      { a: 5500, b: 6500, w: 1 },
    );
  });
});

void describe("homeGapReport", () => {
  const records = [
    rec({
      id: "1",
      providerEventId: "g1",
      outcomeIndex: 0,
      agentBps: 5500,
      referenceBookBps: 6500,
      outcome: 1,
      eventStartsAt: t("2026-11-01T18:00:00Z"),
    }),
    rec({
      id: "2",
      providerEventId: "g2",
      outcomeIndex: 0,
      agentBps: 4500,
      referenceBookBps: 5500,
      outcome: 0,
      eventStartsAt: t("2026-11-01T18:00:00Z"),
    }),
    rec({
      id: "3",
      providerEventId: "g3",
      outcomeIndex: 0,
      agentBps: 6000,
      referenceBookBps: 5000,
      outcome: 0,
      eventStartsAt: t("2026-11-01T21:00:00Z"),
    }),
    rec({
      id: "4",
      providerEventId: "g4",
      outcomeIndex: 0,
      agentBps: 5000,
      referenceBookBps: null,
      outcome: 1,
      eventStartsAt: t("2026-11-02T01:00:00Z"),
    }),
  ];
  const r = homeGapReport(records);

  void it("counts games, those with a book, and the gap distribution", () => {
    assert.equal(r.games, 4);
    assert.equal(r.gamesWithBook, 3);
    // gaps: −1000, −1000, +1000 → mean −333, median −1000, 2 of 3 below the book
    assert.equal(r.meanGapBps, -333);
    assert.equal(r.medianGapBps, -1000);
    assert.ok(Math.abs((r.shareBelowBook ?? 0) - 2 / 3) < 1e-9);
  });

  void it("Brier for both on the same games, and the paired difference with an interval", () => {
    // agent: (0.55−1)²=0.2025, (0.45−0)²=0.2025, (0.60−0)²=0.36 → mean 0.255
    // book:  (0.65−1)²=0.1225, (0.55−0)²=0.3025, (0.50−0)²=0.25 → mean 0.225
    assert.ok(Math.abs((r.agentBrier ?? 0) - 0.255) < 1e-9);
    assert.ok(Math.abs((r.bookBrier ?? 0) - 0.225) < 1e-9);
    assert.ok(Math.abs((r.pairedBrierDiff ?? 0) - 0.03) < 1e-9);
    const ci = r.pairedBrierCi95;
    assert.ok(ci);
    assert.ok(ci[0] < 0.03 && ci[1] > 0.03);
  });

  void it("picks, passes and the home-favourite subgroup", () => {
    // agent picks: g1 home (won ✓), g2 away (home lost ✓), g3 home (lost ✗), g4 pass
    assert.deepEqual(r.agentPicks, { picks: 3, correct: 2, passes: 1 });
    // book picks: g1 home ✓, g2 home ✗, g3 pass (5000); g4 no book
    assert.deepEqual(r.bookPicks, { picks: 2, correct: 1, passes: 1 });
    // home favourites by the book: g1, g2 → agent right on both (g1 home, g2 away), book 1 of 2 home wins
    assert.equal(r.homeFavourite.games, 2);
    assert.equal(r.homeFavourite.agentHitRate, 1);
    assert.equal(r.homeFavourite.bookHitRate, 0.5);
  });

  void it("groups by kickoff date", () => {
    assert.deepEqual(
      r.byDate.map((d) => [d.date, d.games]),
      [
        ["2026-11-01", 3],
        ["2026-11-02", 1],
      ],
    );
  });

  void it("is empty-safe", () => {
    const e = homeGapReport([]);
    assert.equal(e.games, 0);
    assert.equal(e.meanGapBps, null);
    assert.equal(e.pairedBrierCi95, null);
  });
});

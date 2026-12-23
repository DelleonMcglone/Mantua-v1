/** Audit A-3: every book's opening and latest line, and the append-only plan. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseScheduleBookLines, parseScheduleLine } from "./line.ts";
import { lineCoverage, planLineHistory } from "./line-history.ts";

const ml = (open: [string, string, string?], close?: [string, string, string?]) => ({
  home: { open: { odds: open[0] }, ...(close ? { close: { odds: close[0] } } : {}) },
  away: { open: { odds: open[1] }, ...(close ? { close: { odds: close[1] } } : {}) },
  ...(open[2] !== undefined
    ? { draw: { open: { odds: open[2] }, ...(close?.[2] ? { close: { odds: close[2] } } : {}) } }
    : {}),
});

const competition = {
  odds: [
    { provider: { name: "DraftKings" }, moneyline: ml(["-150", "+130"], ["-200", "+170"]) },
    { provider: { name: "ESPN BET" }, moneyline: ml(["-140", "+120"]) },
    { provider: { name: "Broken" }, moneyline: ml(["x", "y"]) },
  ],
};

void describe("parseScheduleBookLines (A-3)", () => {
  void it("reads every usable book's opening and latest line", () => {
    const books = parseScheduleBookLines(competition, false);
    assert.deepEqual(
      books.map((b) => b.book),
      ["DraftKings", "ESPN BET"],
    );
    const dk = books.at(0);
    assert.ok(dk?.open && dk.current);
    assert.ok(dk.current.homeBps > dk.open.homeBps, "the line moved toward home");
    // A book with only an opening line: its latest is the opening line.
    assert.deepEqual(books[1]?.current, books[1]?.open);
  });

  void it("needs all three soccer prices", () => {
    const soccer = { odds: [{ provider: { name: "B" }, moneyline: ml(["+150", "+180", "+220"]) }] };
    assert.equal(parseScheduleBookLines(soccer, true).length, 1);
    const two = { odds: [{ provider: { name: "B" }, moneyline: ml(["+150", "+180"]) }] };
    assert.equal(parseScheduleBookLines(two, true).length, 0);
  });

  void it("leaves the market rule's single line unchanged", () => {
    const line = parseScheduleLine(competition, false);
    assert.ok(line);
    assert.equal(line.book, "DraftKings");
    assert.equal(line.homeBps, parseScheduleBookLines(competition, false).at(0)?.current?.homeBps);
  });
});

void describe("planLineHistory (A-3)", () => {
  const books = parseScheduleBookLines(competition, false);
  const read = [{ providerEventId: "e1", startsAt: 2_000_000_000, books }];
  const at = new Date("2026-12-20T12:00:00Z");

  void it("first read: an opening and a latest row per book", () => {
    const plan = planLineHistory("espn", "nba", read, [], at);
    assert.equal(plan.length, 4);
    assert.deepEqual(
      plan.map((r) => `${r.book}:${r.kind}`),
      ["DraftKings:open", "DraftKings:current", "ESPN BET:open", "ESPN BET:current"],
    );
  });

  void it("appends only what changed; the opening line is never stored twice", () => {
    const first = planLineHistory("espn", "nba", read, [], at);
    const latest = first.map((r) => ({
      providerEventId: r.providerEventId,
      startsAt: r.startsAt,
      book: r.book,
      kind: r.kind,
      homeBps: r.homeBps,
      drawBps: r.drawBps ?? null,
      awayBps: r.awayBps,
    }));
    assert.equal(planLineHistory("espn", "nba", read, latest, at).length, 0);
    const moved = latest.map((r) =>
      r.book === "DraftKings" && r.kind === "current" ? { ...r, homeBps: r.homeBps - 50 } : r,
    );
    const next = planLineHistory("espn", "nba", read, moved, at);
    assert.deepEqual(
      next.map((r) => `${r.book}:${r.kind}`),
      ["DraftKings:current"],
    );
  });

  void it("coverage: opening lines, books per game and the last read's lead time", () => {
    const start = new Date("2026-12-20T20:00:00Z");
    const c = lineCoverage([
      {
        providerEventId: "a",
        book: "X",
        kind: "open",
        readAt: new Date("2026-12-19T20:00:00Z"),
        startsAt: start,
      },
      {
        providerEventId: "a",
        book: "X",
        kind: "current",
        readAt: new Date("2026-12-20T18:00:00Z"),
        startsAt: start,
      },
      {
        providerEventId: "a",
        book: "Y",
        kind: "current",
        readAt: new Date("2026-12-20T16:00:00Z"),
        startsAt: start,
      },
      {
        providerEventId: "b",
        book: "X",
        kind: "current",
        readAt: new Date("2026-12-20T10:00:00Z"),
        startsAt: start,
      },
    ]);
    assert.equal(c.games, 2);
    assert.equal(c.withOpen, 1);
    assert.equal(c.booksPerGame, 1.5);
    assert.equal(c.minLeadHours, 2);
    assert.equal(c.maxLeadHours, 10);
    assert.equal(c.medianLeadHours, 6);
  });
});

void describe("point-in-time line identity", () => {
  void it("captures reschedules at unchanged odds and hashes content independently of read time", () => {
    const prices = { homeBps: 5200, awayBps: 4800 };
    const plan = (startsAt: number, readAt: number, league = "nba") =>
      planLineHistory(
        "espn",
        league,
        [{ providerEventId: "e", startsAt, books: [{ book: "X", current: prices }] }],
        [
          {
            providerEventId: "e",
            book: "X",
            kind: "current",
            startsAt: new Date(100000),
            drawBps: null,
            ...prices,
          },
        ],
        new Date(readAt),
      );
    assert.equal(plan(100, 1).length, 0);
    const hash = plan(101, 1)[0].contentHash;
    assert.match(hash ?? "", /^[0-9a-f]{64}$/);
    assert.equal(plan(101, 2)[0].contentHash, hash);
    assert.notEqual(plan(102, 1)[0].contentHash, hash);
    assert.notEqual(plan(101, 1, "wnba")[0].contentHash, hash);
  });
});

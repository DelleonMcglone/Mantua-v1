/**
 * Task 116 — the divergence chart ranks only like-for-like model gaps.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { gapsAdapter, slateAdapter } from "./adapter-divergence.ts";
import type { Divergence } from "./visualization-types.ts";

const ctx = { steps: [] };
const gap = (id: string, gapPoints: number, over: Record<string, unknown> = {}) => ({
  providerEventId: id,
  game: `Away ${id} at Home ${id}`,
  outcome: `Home ${id}`,
  gapPoints,
  reference: "book",
  phase: "pregame",
  mantuaSource: "model",
  ...over,
});

void describe("gapsAdapter", () => {
  void it("ranks signed gaps by size and names what each is compared with", () => {
    const [v] = gapsAdapter(
      {
        status: "ok",
        gaps: [gap("a", 1.5), gap("b", -5.6), gap("c", 6.2, { reference: "pool" }), gap("d", -2.4)],
      },
      ctx,
    ) as Divergence[];
    assert.deepEqual(
      v.rows.map((r) => r.gapPoints),
      [6.2, -5.6, -2.4, 1.5],
    );
    assert.equal(v.rows[0]?.detail, "vs Mantua market");
    assert.equal(v.rows[1]?.detail, "vs sportsbook line");
    assert.equal(v.comparison, "Mantua's model − reference");
    assert.match(v.notes[0], /not an edge/);
  });

  void it("leaves out live games, consensus rows and rows that do not say", () => {
    const [v] = gapsAdapter(
      {
        status: "ok",
        gaps: [
          gap("live", 12, { phase: "live" }),
          gap("consensus", 0, { mantuaSource: "market consensus" }),
          gap("old", 9, { phase: undefined, mantuaSource: undefined }),
          gap("kept", 3),
        ],
      },
      ctx,
    ) as Divergence[];
    assert.deepEqual(
      v.rows.map((r) => r.id),
      ["kept"],
    );
  });

  void it("draws nothing for a consensus-only scan, all-zero gaps, or a bad result", () => {
    const consensus = [gap("a", 0, { mantuaSource: "market consensus" })];
    assert.deepEqual(gapsAdapter({ status: "ok", gaps: consensus }, ctx), []);
    assert.deepEqual(gapsAdapter({ status: "ok", gaps: [gap("a", 0)] }, ctx), []);
    assert.deepEqual(gapsAdapter({ status: "unknown_league" }, ctx), []);
    assert.deepEqual(gapsAdapter({ status: "ok", gaps: "none" }, ctx), []);
    assert.deepEqual(gapsAdapter({ status: "ok", gaps: [{ gapPoints: "6.2" }] }, ctx), []);
  });

  void it("keeps the eight largest and says how many there were", () => {
    const gaps = Array.from({ length: 11 }, (_, n) => gap(`g${String(n)}`, n + 1));
    const [v] = gapsAdapter({ status: "ok", gaps }, ctx) as Divergence[];
    assert.equal(v.rows.length, 8);
    assert.match(v.notes[1], /8 largest of 11/);
  });
});

void describe("slateAdapter", () => {
  const row = (id: string, gapPoints: number | null, over: Record<string, unknown> = {}) => ({
    providerEventId: id,
    matchup: `A at ${id}`,
    phase: "pregame",
    favorite: `Team ${id}`,
    referenceSource: "book",
    gapPoints,
    mantuaSource: "model",
    ...over,
  });
  const slate = (overview: unknown[]) => ({
    status: "ok",
    header: { dataCheckedAt: "2026-12-10T02:00:00.000Z" },
    overview,
  });

  void it("draws the favourites' gaps and shares the gap scan's chart id", () => {
    const [v] = slateAdapter(
      slate([row("a", 3.8), row("b", null), row("c", -2.4)]),
      ctx,
    ) as Divergence[];
    assert.deepEqual(
      v.rows.map((r) => [r.outcome, r.gapPoints]),
      [
        ["Team a", 3.8],
        ["Team c", -2.4],
      ],
    );
    assert.equal(v.id, "divergence:model:a,c");
    assert.equal(v.asOf, "2026-12-10T02:00:00.000Z");
  });

  void it("omits consensus rows and rows that do not say what Mantua's number is", () => {
    const consensus = slate([row("a", 0, { mantuaSource: "market consensus" })]);
    assert.deepEqual(slateAdapter(consensus, ctx), []);
    assert.deepEqual(slateAdapter(slate([row("a", 4, { mantuaSource: undefined })]), ctx), []);
  });

  void it("gives the same games one id whichever tool read them, and other games another", () => {
    const fromSlate = slateAdapter(slate([row("a", 3.8), row("c", -2.4)]), ctx)[0];
    const fromScan = gapsAdapter({ status: "ok", gaps: [gap("c", 2.4), gap("a", 3.8)] }, ctx)[0];
    assert.equal(fromSlate.id, fromScan.id);
    assert.notEqual(gapsAdapter({ status: "ok", gaps: [gap("z", 5)] }, ctx)[0]?.id, fromScan.id);
  });
});

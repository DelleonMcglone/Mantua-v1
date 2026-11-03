import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "../fixture.ts";
import { PROMOTION_CRITERIA } from "./promotion-criteria.ts";
import { pairShadow, shadowModelReport, shadowReport } from "./shadow-report.ts";

const V = "elo-shadow-test";
const t = (iso: string) => new Date(iso);
const kick = (d: number) => t(`2026-11-${String(d).padStart(2, "0")}T18:00:00Z`);

/** One game: a legacy page view and two shadow checkpoints; the later checkpoint pairs. */
function game(
  id: string,
  day: number,
  legacy: number,
  shadow24: number,
  shadow1: number,
  book: number,
  won: 0 | 1,
  closing: number | null = book,
) {
  return [
    rec({
      id: `${id}-legacy`,
      providerEventId: id,
      source: "page",
      outcomeIndex: 0,
      agentBps: legacy,
      referenceBookBps: book,
      closingBps: closing,
      outcome: won,
      eventStartsAt: kick(day),
      createdAt: t(`2026-11-${String(day).padStart(2, "0")}T10:00:00Z`),
    }),
    rec({
      id: `${id}-s24`,
      providerEventId: id,
      source: "shadow_elo",
      modelVersion: V,
      checkpoint: "t24",
      outcomeIndex: 0,
      agentBps: shadow24,
      referenceBookBps: book,
      closingBps: closing,
      outcome: won,
      eventStartsAt: kick(day),
      createdAt: t(`2026-11-${String(day - 1).padStart(2, "0")}T18:30:00Z`),
    }),
    rec({
      id: `${id}-s1`,
      providerEventId: id,
      source: "shadow_elo",
      modelVersion: V,
      checkpoint: "t1",
      outcomeIndex: 0,
      agentBps: shadow1,
      referenceBookBps: book,
      closingBps: closing,
      outcome: won,
      eventStartsAt: kick(day),
      createdAt: t(`2026-11-${String(day).padStart(2, "0")}T17:30:00Z`),
    }),
  ];
}

const records = [
  ...game("g1", 5, 5200, 6300, 6400, 6500, 1),
  ...game("g2", 5, 5000, 3800, 3700, 3500, 0),
  ...game("g3", 6, 5500, 5600, 5800, 6000, 0),
  // A shadow row with no legacy view: never paired.
  rec({
    id: "g4-s1",
    providerEventId: "g4",
    source: "shadow_elo",
    modelVersion: V,
    checkpoint: "t1",
    outcomeIndex: 0,
    agentBps: 7000,
    outcome: 1,
    eventStartsAt: kick(6),
  }),
  // An unsettled shadow row: counted as a row, not settled.
  rec({
    id: "g5-s24",
    providerEventId: "g5",
    source: "shadow_elo",
    modelVersion: V,
    checkpoint: "t24",
    outcomeIndex: 0,
    agentBps: 5000,
    outcome: null,
    eventStartsAt: kick(8),
  }),
];

void describe("shadow report (Task 087, D-134)", () => {
  void it("pairs the latest settled shadow checkpoint with the legacy home view of the same game", () => {
    const pairs = pairShadow(records, V);
    assert.deepEqual(
      pairs.map((p) => [
        p.providerEventId,
        p.checkpoint,
        p.shadowBps,
        p.legacyBps,
        p.bookBps,
        p.homeWon,
      ]),
      [
        ["g1", "t1", 6400, 5200, 6500, 1],
        ["g2", "t1", 3700, 5000, 3500, 0],
        ["g3", "t1", 5800, 5500, 6000, 0],
      ],
    );
  });

  void it("scores shadow, legacy and book on the paired games and counts rows by checkpoint", () => {
    const r = shadowModelReport(records, V);
    assert.equal(r.rows, 8);
    assert.equal(r.settled, 7);
    assert.equal(r.paired, 3);
    assert.deepEqual(r.byCheckpoint, { t24: 4, t1: 4 });
    // shadow: (0.64−1)²=0.1296, (0.37)²=0.1369, (0.58)²=0.3364 → 0.2010
    assert.ok(Math.abs((r.shadow.brier ?? 0) - 0.201) < 1e-4);
    // legacy: (0.52−1)²=0.2304, 0.25, 0.3025 → 0.2610
    assert.ok(Math.abs((r.legacy.brier ?? 0) - 0.261) < 1e-4);
    assert.ok(Math.abs((r.pairedBrierDiff ?? 0) - (0.201 - 0.261)) < 1e-4);
    assert.equal(r.book.n, 3);
  });

  void it("favourite bands, subgroups and disagreement bands are built from the pairs", () => {
    const r = shadowModelReport(records, V);
    assert.deepEqual(
      r.favouriteBands.map((b) => [b.band, b.n]),
      [
        ["35–45%", 1],
        ["55–65%", 1],
        ["65–75%", 1],
      ],
    );
    assert.deepEqual(
      r.subgroups.map((s) => [s.name, s.n]),
      [
        ["home favourite (book > 50%)", 2],
        ["home underdog (book < 50%)", 1],
      ],
    );
    // |shadow − closing|: g1 100, g2 200, g3 200 → all in the 0–5 pts band; shadow side: g1 below close & home won → lost; g2 above & home lost → lost; g3 below & home lost → won.
    assert.deepEqual(r.disagreement, [
      {
        band: "0–5 pts",
        n: 3,
        shadowSideWon: 1,
        shadowBrier: r.shadow.brier,
        closingBrier: r.book.brier,
      },
    ]);
  });

  void it("the promotion criteria are the predeclared ones and are not met on three games", () => {
    const r = shadowModelReport(records, V);
    assert.equal(r.promotion.version, PROMOTION_CRITERIA.version);
    assert.equal(r.promotion.allMet, false);
    const names = r.promotion.criteria.map((c) => c.name);
    assert.ok(
      names.includes("paired settled games") &&
        names.includes("95% interval of paired difference excludes zero"),
    );
    assert.equal(r.promotion.criteria[0]?.met, false); // 3 < 120
    assert.equal(
      r.promotion.criteria[0]?.required,
      `≥ ${String(PROMOTION_CRITERIA.minPairedGames)}`,
    );
  });

  void it("one report per shadow model version; none when there are no shadow rows", () => {
    assert.deepEqual(
      shadowReport(records).map((r) => r.modelVersion),
      [V],
    );
    assert.deepEqual(shadowReport([rec({ id: "x", source: "page" })]), []);
  });
});

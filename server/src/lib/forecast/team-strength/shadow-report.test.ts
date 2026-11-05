import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "../fixture.ts";
import { PROMOTION_CRITERIA } from "./promotion-criteria.ts";
import { ALIGNMENT_WINDOWS_VERSION } from "./shadow-alignment.ts";
import {
  CHECKPOINT_SOURCE,
  EVALUATION_SOURCES,
  pairShadow,
  shadowModelReport,
  shadowReport,
} from "./shadow-report.ts";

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
    assert.ok(
      r.promotion.criteria[0]?.required.startsWith(
        `≥ ${String(PROMOTION_CRITERIA.minPairedGames)}`,
      ),
    );
    assert.equal(r.promotion.look.name, "collecting");
    assert.equal(r.promotion.promotable, false);
  });

  void it("one report per shadow model version; none when there are no shadow rows", () => {
    assert.deepEqual(
      shadowReport(records).map((r) => r.modelVersion),
      [V],
    );
    assert.deepEqual(shadowReport([rec({ id: "x", source: "page" })]), []);
  });
});

/** Task 088 — the fixture above plus one aligned game and one stale-legacy game. */
const alignedRecords = [
  ...records,
  // g6: legacy view 90 minutes before the t1 row — inside the 2 h window.
  rec({
    id: "g6-legacy",
    providerEventId: "g6",
    source: "analyst",
    agentBps: 6000,
    referenceBookBps: 6200,
    outcome: 1,
    eventStartsAt: kick(8),
    createdAt: t("2026-11-08T16:00:00Z"),
  }),
  rec({
    id: "g6-s1",
    providerEventId: "g6",
    source: "shadow_elo",
    modelVersion: V,
    checkpoint: "t1",
    agentBps: 6300,
    referenceBookBps: 6200,
    outcome: 1,
    eventStartsAt: kick(8),
    createdAt: t("2026-11-08T17:30:00Z"),
  }),
  // g7: a t24 row only, and a legacy view 30 h earlier — paired, never aligned.
  rec({
    id: "g7-legacy",
    providerEventId: "g7",
    source: "page",
    agentBps: 4500,
    referenceBookBps: 4000,
    outcome: 0,
    eventStartsAt: kick(9),
    createdAt: t("2026-11-07T12:30:00Z"),
  }),
  rec({
    id: "g7-s24",
    providerEventId: "g7",
    source: "shadow_elo",
    modelVersion: V,
    checkpoint: "t24",
    agentBps: 4200,
    referenceBookBps: 4000,
    outcome: 0,
    eventStartsAt: kick(9),
    createdAt: t("2026-11-08T18:30:00Z"),
  }),
];

void describe("shadow report — equal-information pairing (Task 088)", () => {
  void it("every pair carries both timestamps and the gap in hours (shadow − legacy)", () => {
    const by = new Map(pairShadow(alignedRecords, V).map((p) => [p.providerEventId, p]));
    assert.equal(by.get("g1")?.gapHours, 7.5);
    assert.equal(by.get("g6")?.gapHours, 1.5);
    assert.equal(by.get("g7")?.gapHours, 30);
    assert.equal(by.get("g6")?.legacyCreatedAt.toISOString(), "2026-11-08T16:00:00.000Z");
    assert.equal(by.get("g6")?.shadowCreatedAt.toISOString(), "2026-11-08T17:30:00.000Z");
  });

  void it("a stale legacy view stays in the best-available pairing and leaves the aligned one", () => {
    const r = shadowModelReport(alignedRecords, V);
    assert.equal(r.paired, 5);
    assert.equal(r.promotion.criteria[0]?.observed, "5");
    assert.equal(r.alignmentVersion, ALIGNMENT_WINDOWS_VERSION);
    assert.deepEqual(
      r.alignment.map((l) => [l.checkpoint, l.pairs, l.aligned, l.windowHours, l.medianGapHours]),
      [
        ["t1", 4, 1, 2, 7.5],
        ["t24", 1, 0, 6, 30],
      ],
    );
    assert.equal(r.pairedAligned, 1);
    assert.equal(r.promotionAligned.version, r.promotion.version);
    assert.equal(r.promotionAligned.criteria[0]?.observed, "1");
    assert.equal(r.promotionAligned.allMet, false);
    // One aligned game: the paired difference exists, the interval does not.
    assert.equal(r.promotionAligned.criteria[2]?.observed, "—");
    assert.equal(r.promotionAligned.criteria[2]?.met, null);
  });

  void it("the best-available block is unchanged by the aligned one", () => {
    const base = shadowModelReport(records, V);
    const withExtra = shadowModelReport(alignedRecords, V);
    assert.deepEqual(
      base.promotion.criteria.map((c) => c.name),
      withExtra.promotion.criteria.map((c) => c.name),
    );
    assert.deepEqual(base.alignment, [
      {
        checkpoint: "t1",
        pairs: 3,
        aligned: 0,
        windowHours: 2,
        medianGapHours: 7.5,
        p90GapHours: 7.5,
      },
    ]);
    assert.equal(base.pairedAligned, 0);
    assert.equal(base.promotionAligned.criteria[0]?.observed, "0");
  });
});

void describe("pairShadow — the same-checkpoint legacy row is preferred (Task 103)", () => {
  const day = 12;
  const base = [
    // The legacy page view, four days before kickoff.
    rec({
      id: "h1-page",
      providerEventId: "h1",
      source: "page",
      agentBps: 5200,
      referenceBookBps: 6500,
      outcome: 1,
      eventStartsAt: kick(day),
      createdAt: t(`2026-11-${String(day - 4).padStart(2, "0")}T10:00:00Z`),
    }),
    // The shadow t1 row, 55 minutes before kickoff.
    rec({
      id: "h1-s1",
      providerEventId: "h1",
      source: "shadow_elo",
      modelVersion: V,
      checkpoint: "t1",
      agentBps: 6400,
      referenceBookBps: 6500,
      outcome: 1,
      eventStartsAt: kick(day),
      createdAt: t(`2026-11-${String(day).padStart(2, "0")}T17:05:00Z`),
    }),
  ];

  void it("pairs with the checkpoint row written at the same tick when one exists", () => {
    const checkpointRow = rec({
      id: "h1-cp1",
      providerEventId: "h1",
      source: CHECKPOINT_SOURCE,
      checkpoint: "t1",
      agentBps: 5600,
      referenceBookBps: 6500,
      outcome: 1,
      eventStartsAt: kick(day),
      createdAt: t(`2026-11-${String(day).padStart(2, "0")}T17:05:03Z`),
    });
    const [pair] = pairShadow([...base, checkpointRow], V);
    assert.ok(pair);
    assert.equal(pair.legacyBps, 5600, "the checkpoint row, not the older page view");
    assert.ok(Math.abs(pair.gapHours) < 0.01, "formed at the same tick");
  });

  void it("falls back to the latest legacy view of any source when no checkpoint row exists", () => {
    const [pair] = pairShadow(base, V);
    assert.ok(pair);
    assert.equal(pair.legacyBps, 5200);
    assert.ok(pair.gapHours > 90, "days apart, as before");
  });

  void it("a checkpoint row for the other checkpoint is not used for this one", () => {
    const t24Row = rec({
      id: "h1-cp24",
      providerEventId: "h1",
      source: CHECKPOINT_SOURCE,
      checkpoint: "t24",
      agentBps: 5900,
      referenceBookBps: 6500,
      outcome: 1,
      eventStartsAt: kick(day),
      createdAt: t(`2026-11-${String(day - 1).padStart(2, "0")}T18:05:00Z`),
    });
    const [pair] = pairShadow([...base, t24Row], V);
    assert.ok(pair);
    assert.equal(pair.legacyBps, 5900, "the t24 checkpoint row is still the latest legacy view");
    assert.ok(pair.gapHours > 20, "and it is a day older than the shadow t1 row");
  });

  void it("checkpoint rows are evaluation-only, like shadow rows", () => {
    assert.ok(EVALUATION_SOURCES.has("shadow_elo"));
    assert.ok(EVALUATION_SOURCES.has(CHECKPOINT_SOURCE));
    assert.ok(!EVALUATION_SOURCES.has("page"));
  });
});

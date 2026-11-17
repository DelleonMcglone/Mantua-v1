import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { qbAdjustment, type QbAdjustInput, type TeamStart } from "./qb-adjust.ts";
import { qbValueAt, QB_PRIOR, type QbGame } from "./qb-value.ts";

const H = 3_600_000;
const W = 7 * 24 * H;
const K = Date.parse("2024-10-06T17:00:00Z");
const start = (n: number, qb: string): TeamStart => ({
  gameId: `g${String(n)}`,
  season: 2024,
  kickoffMs: K - n * W,
  qb,
});
const VALUES: Record<string, number> = { star: 0.2, backup: -0.15, rookie: -0.1 };
const input = (over: Partial<QbAdjustInput>): QbAdjustInput => ({
  season: 2024,
  asOfMs: K - 24 * H,
  mode: "report",
  starts: [start(1, "star"), start(2, "star"), start(3, "star"), start(4, "star")],
  announcedStarter: null,
  statusOf: () => null,
  qbValue: (id) => (id ? (VALUES[id] ?? QB_PRIOR.epaPerDropback) : QB_PRIOR.epaPerDropback),
  playProb: { Questionable: 0.75, Doubtful: 0.2 },
  ...over,
});

void describe("qbValueAt (Task 004 WS3)", () => {
  const games: QbGame[] = [
    { playerId: "x", season: 2024, gameId: "a", team: "KC", dropbacks: 40, epa: 8 },
    { playerId: "x", season: 2024, gameId: "b", team: "KC", dropbacks: 40, epa: 12 },
  ];
  const kick = (id: string) => (id === "a" ? K - W : id === "b" ? K - 2 * H : undefined);
  void it("shrinks toward replacement: (−0.1·200 + 8) / 240 with only the finished game", () => {
    assert.ok(Math.abs(qbValueAt(games, kick, K, 2024) - (-20 + 8) / 240) < 1e-12);
  });
  void it("no look-ahead: a game still in play at the as_of is excluded; after it ends it counts", () => {
    assert.ok(Math.abs(qbValueAt(games, kick, K + 1.4 * H, 2024) - -12 / 240) < 1e-12);
    assert.ok(Math.abs(qbValueAt(games, kick, K + 1.5 * H, 2024) - (-20 + 20) / 280) < 1e-12);
  });
  void it("an unknown player is replacement level", () => {
    assert.equal(qbValueAt(undefined, kick, K, 2024), QB_PRIOR.epaPerDropback);
  });
});

void describe("qbAdjustment — double-counting guard and status blend", () => {
  void it("the starter behind the rating plays: exactly 0, whatever his value", () => {
    const a = qbAdjustment(input({}));
    assert.equal(a.points, 0);
    assert.equal(a.change, false);
  });
  void it("incumbent Out on the report: backup's value minus the baseline, × 35 dropbacks", () => {
    const a = qbAdjustment(
      input({
        starts: [...input({}).starts, { ...start(5, "backup"), season: 2024 }],
        statusOf: (id) => (id === "star" ? "Out" : null),
      }),
    );
    assert.ok(Math.abs(a.points - (-0.15 - 0.2) * 35) < 1e-9);
    assert.equal(a.change, true);
  });
  void it("Questionable blends 75 / 25 between incumbent and backup; no known backup means replacement level", () => {
    const a = qbAdjustment(input({ statusOf: (id) => (id === "star" ? "Questionable" : null) }));
    const expected = 0.75 * 0.2 + 0.25 * QB_PRIOR.epaPerDropback;
    assert.ok(Math.abs(a.points - (expected - 0.2) * 35) < 1e-9);
    assert.equal(a.change, false);
  });
  void it("report mode never reads the announced starter; inactives mode does", () => {
    const rep = qbAdjustment(input({ announcedStarter: "rookie" }));
    assert.equal(rep.points, 0);
    const inact = qbAdjustment(
      input({ mode: "inactives", asOfMs: K - H, announcedStarter: "rookie" }),
    );
    assert.ok(Math.abs(inact.points - (-0.1 - 0.2) * 35) < 1e-9);
    assert.equal(inact.change, true);
  });
  void it("return from injury: the rating was built on the backup, so the star's return is positive", () => {
    const starts = [start(1, "backup"), start(2, "backup"), start(3, "backup"), start(4, "star")];
    const a = qbAdjustment(
      input({ mode: "inactives", asOfMs: K - H, starts, announcedStarter: "star" }),
    );
    const baseline = (3 * -0.15 + 0.2) / 4;
    assert.ok(Math.abs(a.points - (0.2 - baseline) * 35) < 1e-9);
    assert.ok(a.points > 0);
  });
  void it("starts that had not ended by the as_of are not the incumbent", () => {
    const starts = [{ ...start(0, "rookie"), kickoffMs: K - 2 * H }, ...input({}).starts];
    assert.equal(qbAdjustment(input({ starts, asOfMs: K })).points, 0); // rookie's game still in play
  });
});

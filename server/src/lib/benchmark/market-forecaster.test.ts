import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MarketConsensusForecaster } from "./market-forecaster.ts";
import type { ConsensusPoint } from "./market-forecaster.ts";

const H = 3_600_000;
const K = Date.parse("2025-09-07T17:00:00Z");
const pt = (hoursBefore: number, p: number): ConsensusPoint => ({
  asOfMs: K - hoursBefore * H,
  kickoffMs: K,
  homeProb: p,
  bookCount: 20,
});
const rows = new Map<string, ConsensusPoint[]>([
  ["g1", [pt(168, 0.6), pt(24, 0.62), pt(1, 0.65), pt(0.1, 0.7), pt(-1, 0.9)]],
  ["g2", []],
]);
const make = (variant: ConstructorParameters<typeof MarketConsensusForecaster>[1]) =>
  new MarketConsensusForecaster((id) => Promise.resolve(rows.get(id) ?? []), variant);

void describe("MarketConsensusForecaster (Task 002)", () => {
  void it("offset variant: the consensus available at min(asOf, kickoff − h), never later", async () => {
    const f = make({ kind: "offset", hoursBefore: 1 });
    const at = await f.predict("g1", K - H);
    assert.ok(at);
    assert.equal(at.pHomeWin, 0.65);
    assert.equal(at.asOf, K - H);
    assert.equal(at.source, "market-consensus:offset-1h");
    // asked earlier than the offset: honours the caller's time
    assert.equal((await f.predict("g1", K - 30 * H))?.pHomeWin, 0.6);
    // asked after kickoff: still the T−1h view, not the in-play row
    assert.equal((await f.predict("g1", K + H))?.pHomeWin, 0.65);
  });
  void it("closing variant: the last pre-kickoff row, flagged as a closing line", async () => {
    const f = make({ kind: "closing" });
    const c = await f.predict("g1", K - 24 * H);
    assert.ok(c);
    assert.equal(c.pHomeWin, 0.7);
    assert.equal(f.closingLine, true);
    assert.equal(c.metadata["bookCount"], 20);
  });
  void it("opening variant: the first row", async () => {
    assert.equal((await make({ kind: "opening" }).predict("g1", K))?.pHomeWin, 0.6);
    assert.equal(make({ kind: "opening" }).source, "market-consensus:opening");
  });
  void it("no rows → null, never a guess", async () => {
    assert.equal(await make({ kind: "closing" }).predict("g2", K), null);
    assert.equal(await make({ kind: "offset", hoursBefore: 1 }).predict("g1", K - 200 * H), null);
  });
});

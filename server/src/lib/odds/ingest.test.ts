import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runIngest, type IngestSink } from "./ingest.ts";
import type { HistoricalOddsProvider, OddsSnapshot } from "./provider.ts";
import type { CanonicalGame } from "./schedule.ts";

const K = Date.parse("2023-09-08T00:20:00Z");
const game: CanonicalGame = {
  gameId: "2023_01_DET_KC",
  season: 2023,
  week: 1,
  seasonType: "REG",
  homeTeamKey: "nfl:KC",
  awayTeamKey: "nfl:DET",
  kickoffMs: K,
  neutral: false,
  espnId: null,
  homeScore: 20,
  awayScore: 21,
};
const snapshot = (at: number, credits: number | null): OddsSnapshot => ({
  provider: "fake",
  mode: "historical",
  requestedAt: at,
  snapshotAt: at - 60_000,
  previousSnapshotAt: null,
  nextSnapshotAt: null,
  events: [
    {
      providerEventId: "e1",
      commenceMs: K,
      homeTeamName: "Kansas City Chiefs",
      awayTeamName: "Detroit Lions",
      bookmakers: [
        {
          key: "draftkings",
          title: "DK",
          lastUpdateMs: at - 120_000,
          markets: [
            {
              key: "h2h",
              lastUpdateMs: null,
              outcomes: [
                { name: "Kansas City Chiefs", price: -200 },
                { name: "Detroit Lions", price: 170 },
              ],
            },
          ],
        },
      ],
    },
    {
      providerEventId: "mystery",
      commenceMs: K,
      homeTeamName: "Nowhere Nobodies",
      awayTeamName: "Detroit Lions",
      bookmakers: [],
    },
  ],
  rejected: 1,
  creditsRemaining: credits,
  creditsUsed: null,
});

function fakes(credits: (n: number) => number | null) {
  const asked: number[] = [];
  const provider: HistoricalOddsProvider = {
    name: "fake",
    historicalSnapshot: (at) => {
      asked.push(at.getTime());
      return Promise.resolve(snapshot(at.getTime(), credits(asked.length)));
    },
    currentOdds: () => Promise.resolve(snapshot(Date.now(), null)),
  };
  const written: { requestedAt: number; consensus: number; unmatched: number }[] = [];
  const done = new Set<number>();
  const sink: IngestSink = {
    alreadyFetched: (requestedAtMs) => Promise.resolve(done.has(requestedAtMs)),
    write: (snap, matches, derived) => {
      written.push({
        requestedAt: snap.requestedAt,
        consensus: derived.consensus.length,
        unmatched: matches.filter((m) => m.status !== "matched").length,
      });
      return Promise.resolve();
    },
  };
  return { provider, sink, asked, written, done };
}
const noSleep = async () => {};

void describe("runIngest (Task 001)", () => {
  void it("fetches every planned timestamp once, matches, derives and writes", async () => {
    const f = fakes(() => 1_000_000);
    const s = await runIngest({
      provider: f.provider,
      sink: f.sink,
      games: [game],
      timestamps: [K - 24 * 3_600_000, K - 3_600_000],
      creditFloor: 1000,
      sleep: noSleep,
    });
    assert.deepEqual(f.asked, [K - 24 * 3_600_000, K - 3_600_000]);
    assert.equal(f.written.length, 2);
    assert.equal(f.written[0]?.consensus, 3);
    assert.equal(f.written[0]?.unmatched, 1);
    assert.equal(s.fetched, 2);
    assert.equal(s.skipped, 0);
    assert.equal(s.unmatchedEvents, 2);
    assert.equal(s.rejected, 2);
    assert.equal(s.stoppedAtCreditFloor, false);
  });
  void it("skips timestamps the sink already has (resume)", async () => {
    const f = fakes(() => 1_000_000);
    f.done.add(K - 3_600_000);
    const s = await runIngest({
      provider: f.provider,
      sink: f.sink,
      games: [game],
      timestamps: [K - 24 * 3_600_000, K - 3_600_000],
      creditFloor: 0,
      sleep: noSleep,
    });
    assert.deepEqual(f.asked, [K - 24 * 3_600_000]);
    assert.equal(s.skipped, 1);
  });
  void it("stops at the credit floor after writing the snapshot that revealed it", async () => {
    const f = fakes((n) => (n === 1 ? 500 : 400));
    const s = await runIngest({
      provider: f.provider,
      sink: f.sink,
      games: [game],
      timestamps: [K - 3 * 3_600_000, K - 2 * 3_600_000, K - 3_600_000],
      creditFloor: 1000,
      sleep: noSleep,
    });
    assert.equal(f.asked.length, 1);
    assert.equal(f.written.length, 1);
    assert.equal(s.stoppedAtCreditFloor, true);
    assert.equal(s.remaining, 2);
  });
});

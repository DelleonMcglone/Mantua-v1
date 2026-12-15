import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  scheduleVenueLeague,
  scheduleVenueResult,
  type StoredScheduleGame,
} from "./venue-prices.ts";
import type { RawVenueGame } from "./venue-games.ts";

const NOW = new Date("2026-12-19T09:00:00Z");
const side = (label: string, bps: number) => ({ label, bps, bidBps: bps - 50, askBps: bps + 50 });
const poly: RawVenueGame = {
  venue: "polymarket",
  id: "epl-bre-new-2026-12-19",
  title: "Brentford FC vs. Newcastle United FC",
  url: "https://polymarket.com/event/epl-bre-new-2026-12-19",
  startUtc: "2026-12-19T12:30:00.000Z",
  dateEastern: null,
  teams: [side("Brentford FC", 4950), side("Newcastle United FC", 2550)],
  draw: side("Draw (Brentford FC vs. Newcastle United FC)", 2500),
  liquidityUsd: 60000,
  volumeUsd: null,
  updatedAt: null,
  live: false,
  acceptingOrders: true,
};
const game = (over: Partial<StoredScheduleGame> = {}): StoredScheduleGame => ({
  providerEventId: "740001",
  homeTeam: "Brentford",
  awayTeam: "Newcastle United",
  startsAt: new Date("2026-12-19T12:30:00Z"),
  status: "scheduled",
  lineHomeBps: 4700,
  lineDrawBps: 2700,
  ...over,
});

void describe("venue prices for another league (D-183)", () => {
  void it("names the leagues it reads, and leaves the NFL to its own tool", () => {
    assert.equal(scheduleVenueLeague({ league: "EPL" }), "epl");
    assert.equal(scheduleVenueLeague({ league: "nba" }), "nba");
    assert.equal(scheduleVenueLeague({ league: "nfl" }), null);
    assert.equal(scheduleVenueLeague({}), null);
  });

  void it("gives a soccer game's favourite and its Draw, each beside its own book line", () => {
    const r = scheduleVenueResult(
      "epl",
      [game(), game({ providerEventId: "740002", homeTeam: "Arsenal", awayTeam: "Chelsea" })],
      { polymarket: [poly], kalshi: [], notes: {} },
      {},
      NOW,
    );
    assert.equal(r["status"], "ok");
    assert.deepEqual(r["unmatched"], ["Arsenal v Chelsea"]);
    const [row] = r["games"] as Record<string, unknown>[];
    assert.ok(row);
    assert.equal(row["matchup"], "Brentford v Newcastle United");
    assert.equal(row["favorite"], "Brentford");
    assert.equal(row["bookBps"], 4700);
    assert.equal((row["polymarket"] as { bps: number }).bps, 4950);
    assert.deepEqual(row["draw"], {
      bookBps: 2700,
      polymarket: { bps: 2500, comparison: "pregame", gapVsBookPoints: -2 },
      kalshi: null,
    });
  });

  void it("compares nothing with the pregame line once the game is in play", () => {
    const r = scheduleVenueResult(
      "epl",
      [game({ status: "in_progress", startsAt: new Date("2026-12-19T08:30:00Z") })],
      {
        polymarket: [{ ...poly, startUtc: "2026-12-19T08:30:00.000Z", live: true }],
        kalshi: null,
        notes: { kalshi: "down" },
      },
      {},
      NOW,
    );
    const [row] = r["games"] as Record<string, unknown>[];
    assert.equal(row["bookBps"], null);
    assert.equal((row["draw"] as { bookBps: number | null }).bookBps, null);
  });

  void it("says the comparison is unavailable when no venue could be read", () => {
    const r = scheduleVenueResult(
      "nba",
      [game()],
      { polymarket: null, kalshi: null, notes: { polymarket: "timeout", kalshi: "503" } },
      {},
      NOW,
    );
    assert.equal(r["status"], "unavailable");
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ScheduleEvent } from "../schedule/espn-schedule.ts";
import type { RegistryLeague } from "../schedule/registry.ts";
import type { ScheduleStore } from "../schedule/sync.ts";
import { gameTransitions, type StatusSnapshot } from "./live-alerts.ts";
import { withGameAlerts } from "./schedule-game-alerts.ts";

const league = (id: string, sportId: string) =>
  ({ leagueId: id, sportId }) as unknown as RegistryLeague;
const game = (status: ScheduleEvent["status"]): ScheduleEvent => ({
  providerEventId: "740001",
  startsAt: 1_800_000_000,
  status,
  home: { key: "epl:LIV", providerId: "364", name: "Liverpool" } as ScheduleEvent["home"],
  away: { key: "epl:EVE", providerId: "368", name: "Everton" } as ScheduleEvent["away"],
  seasonType: "regular",
});

function fakeStore(log: string[]): ScheduleStore {
  return {
    upsertGames: () => {
      log.push("write");
      return Promise.resolve({ inserted: 0, updated: 1 });
    },
    saveFacts: () => Promise.resolve(),
    saveNextSeason: () => Promise.resolve(),
    leaguesInPlay: () => Promise.resolve([]),
    fillBroadcasts: () => Promise.resolve(0),
  };
}

void describe("schedule league game alerts (D-183)", () => {
  void it("reads stored statuses before the write and alerts on the kickoff after it", async () => {
    const log: string[] = [];
    const calls: { league: string; homeFirst: boolean; phases: string[] }[] = [];
    const store = withGameAlerts(fakeStore(log), {
      statuses: (ids) => {
        log.push(`read ${ids.join(",")}`);
        return Promise.resolve([{ providerEventId: "740001", status: "scheduled" }]);
      },
      alert: (id, before: readonly StatusSnapshot[], after, schedule) => {
        log.push("alert");
        const phases = gameTransitions(before, after).map((t) => t.phase);
        calls.push({ league: id, homeFirst: schedule.homeFirst, phases });
        return Promise.resolve(phases.length);
      },
      warn: () => undefined,
    });
    const counts = await store.upsertGames(league("epl", "soccer"), [game("in_progress")]);
    assert.deepEqual(counts, { inserted: 0, updated: 1 });
    assert.deepEqual(log, ["read 740001", "write", "alert"]);
    assert.deepEqual(calls, [{ league: "epl", homeFirst: true, phases: ["kickoff"] }]);
    assert.equal(store.sent(), 1);

    await store.upsertGames(league("nba", "basketball"), [game("final")]);
    assert.equal(calls[1]?.homeFirst, false);
  });

  void it("never fails the write when the statuses or the alerts fail", async () => {
    const log: string[] = [];
    const warnings: string[] = [];
    const unread = withGameAlerts(fakeStore(log), {
      statuses: () => Promise.reject(new Error("db down")),
      alert: () => {
        log.push("alert");
        return Promise.resolve(1);
      },
      warn: (_d, message) => warnings.push(message),
    });
    await unread.upsertGames(league("epl", "soccer"), [game("in_progress")]);
    assert.deepEqual(log, ["write"], "no statuses → no alert, write still happens");

    const failing = withGameAlerts(fakeStore(log), {
      statuses: () => Promise.resolve([]),
      alert: () => Promise.reject(new Error("push down")),
      warn: (_d, message) => warnings.push(message),
    });
    const counts = await failing.upsertGames(league("epl", "soccer"), [game("final")]);
    assert.equal(counts.updated, 1);
    assert.equal(failing.sent(), 0);
    assert.equal(warnings.length, 2);
  });
});

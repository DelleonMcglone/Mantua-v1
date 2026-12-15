import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolvePaperSide } from "./paper-side.ts";

const never = () => Promise.reject(new Error("lookup must not run"));

void describe("resolvePaperSide", () => {
  void it("uses a numeric event id as given, without a lookup", async () => {
    assert.deepEqual(
      await resolvePaperSide(
        { providerEventId: "401873082", outcomeIndex: 0, team: "Bills" },
        never,
      ),
      { ok: true, providerEventId: "401873082", outcomeIndex: 0 },
    );
  });
  void it("finds the game and the side from a team name", async () => {
    const lookup = (team: string) =>
      Promise.resolve({
        status: "ok",
        teamSide: team === "Chiefs" ? "away" : "home",
        game: { providerEventId: "401873082" },
      });
    assert.deepEqual(await resolvePaperSide({ team: " Bills " }, lookup), {
      ok: true,
      providerEventId: "401873082",
      outcomeIndex: 0,
    });
    assert.deepEqual(await resolvePaperSide({ team: "Chiefs" }, lookup), {
      ok: true,
      providerEventId: "401873082",
      outcomeIndex: 1,
    });
  });
  void it("a guessed, non-numeric id falls back to the team name", async () => {
    const lookup = () =>
      Promise.resolve({ status: "ok", teamSide: "home", game: { providerEventId: "401873082" } });
    assert.deepEqual(
      await resolvePaperSide(
        { providerEventId: "KC-BUF-2026", outcomeIndex: 1, team: "Bills" },
        lookup,
      ),
      { ok: true, providerEventId: "401873082", outcomeIndex: 0 },
    );
  });
  void it("says so when the team has no game", async () => {
    const r = await resolvePaperSide({ team: "Bills" }, () =>
      Promise.resolve({ status: "not_found", note: "No games recorded for Buffalo Bills." }),
    );
    assert.deepEqual(r, {
      ok: false,
      reason: 'No game found for "Bills". No games recorded for Buffalo Bills.',
    });
  });
  void it("leaves the existing validation to speak when neither is usable", async () => {
    assert.equal(await resolvePaperSide({ providerEventId: "abc" }, never), null);
    assert.equal(await resolvePaperSide({ providerEventId: "401873082" }, never), null);
  });

  void it("finds another league's team when the NFL has none, and its Draw (D-183)", async () => {
    const nflMiss = () => Promise.resolve({ status: "not_found", note: "No such NFL team." });
    const liverpool = {
      status: "ok" as const,
      providerEventId: "740001",
      league: "epl",
      teamSide: "away" as const,
      team: "Liverpool",
      threeWay: true,
    };
    const asked: (string | undefined)[] = [];
    const schedule = (_team: string, league: string | undefined) => {
      asked.push(league);
      return Promise.resolve(liverpool);
    };
    assert.deepEqual(await resolvePaperSide({ team: "Liverpool" }, nflMiss, schedule), {
      ok: true,
      providerEventId: "740001",
      outcomeIndex: 1,
    });
    assert.deepEqual(
      await resolvePaperSide({ team: "Liverpool", outcomeIndex: 2 }, nflMiss, schedule),
      { ok: true, providerEventId: "740001", outcomeIndex: 2 },
    );
    // A named league skips the NFL lookup altogether.
    assert.deepEqual(
      await resolvePaperSide({ team: "Liverpool", league: "EPL" }, never, schedule),
      { ok: true, providerEventId: "740001", outcomeIndex: 1 },
    );
    assert.deepEqual(asked, [undefined, undefined, "epl"]);
  });

  void it("never trades a draw where there is none, and refuses an ambiguous name", async () => {
    const nflHit = () =>
      Promise.resolve({ status: "ok", teamSide: "home", game: { providerEventId: "401873082" } });
    assert.deepEqual(await resolvePaperSide({ team: "Bills", outcomeIndex: 2 }, nflHit, never), {
      ok: false,
      reason: "An NFL game has no draw to trade.",
    });
    const nflMiss = () => Promise.resolve({ status: "not_found" });
    const knicks = () =>
      Promise.resolve({
        status: "ok" as const,
        providerEventId: "401",
        league: "nba",
        teamSide: "home" as const,
        team: "New York Knicks",
        threeWay: false,
      });
    assert.deepEqual(await resolvePaperSide({ team: "Knicks", outcomeIndex: 2 }, nflMiss, knicks), {
      ok: false,
      reason: "New York Knicks's game has no draw to trade.",
    });
    const both = () =>
      Promise.resolve({
        status: "ambiguous" as const,
        teams: [
          { team: "Florida Panthers", league: "NHL" },
          { team: "Pittsburgh Panthers", league: "NCAAF" },
        ],
      });
    assert.deepEqual(await resolvePaperSide({ team: "Panthers", league: "nhl" }, never, both), {
      ok: false,
      reason:
        '"Panthers" fits more than one team: Florida Panthers (NHL), Pittsburgh Panthers (NCAAF). Say which team or league.',
    });
    // Nothing anywhere: the NFL's own words are kept.
    const none = () => Promise.resolve({ status: "not_found" as const });
    assert.deepEqual(await resolvePaperSide({ team: "Bills" }, nflMiss, none), {
      ok: false,
      reason: 'No game found for "Bills".',
    });
  });
});

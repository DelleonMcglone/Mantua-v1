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
});

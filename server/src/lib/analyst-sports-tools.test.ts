import { test } from "node:test";
import assert from "node:assert/strict";

process.env["NODE_ENV"] ??= "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

void test("the analyst can read a game in progress: live state and play-by-play", async () => {
  const { ANALYST_SPORTS_TOOL_NAMES, analystSportsTools } =
    await import("./analyst-sports-tools.ts");
  for (const name of ["get_live_game_state", "get_play_by_play"]) {
    assert.ok(ANALYST_SPORTS_TOOL_NAMES.includes(name), `${name} has a runner`);
    // A runner without the agent's definition would never be offered to the model.
    assert.ok(
      analystSportsTools().some((t) => t.name === name),
      `${name} is offered`,
    );
  }
});

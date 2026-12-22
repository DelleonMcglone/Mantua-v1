import assert from "node:assert/strict";
import test from "node:test";
import { materializeFeatures } from "./features.ts";
import { featureSource } from "./feature-rights.ts";

test("unknown or uncleared inputs fail before any query for the whole feature batch", async () => {
  let opened = false;
  const db = {
    transaction: () => {
      opened = true;
      throw new Error("unexpected read");
    },
  };
  const key = {
    provider: "espn",
    providerEventId: "g",
    leagueSlug: "nba",
    book: "X",
    kind: "current",
    asOf: new Date(),
  } as const;
  for (const purpose of ["model_training", "evaluation"] as const) {
    for (const provider of ["unknown", "espn", "sportradar", "toString"]) {
      await assert.rejects(materializeFeatures(db, [{ ...key, provider }], purpose), /refused/);
    }
  }
  assert.throws(() => featureSource("sportradar", "nfl", "model_training"), /refused/);
  await assert.rejects(materializeFeatures(db, [], "evaluation"), /Empty/);
  assert.equal(opened, false);
});

import assert from "node:assert/strict";
import { test } from "node:test";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { idsIn } = await import("./named.ts");

void test("the ids of a result, wherever they are, each once", () => {
  const id = `0x${"a".repeat(64)}`;
  const legs = [{ providerEventId: "401" }, { providerEventId: "402", market: { marketId: id } }];
  assert.deepEqual(idsIn({ legs }, { providerEventId: "401", marketId: "0xshort" }, null), {
    games: ["401", "402"],
    markets: [id],
  });
  assert.equal(
    idsIn(Array.from({ length: 500 }, (_, i) => ({ providerEventId: String(i) }))).games.length,
    60,
  );
});

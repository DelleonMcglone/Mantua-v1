import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { VENUE_HOSTS, safeLink } from "./link-policy.ts";

void describe("SEC-019 — safeLink", () => {
  void it("links https URLs on Mantua's hosts and their subdomains", () => {
    assert.equal(safeLink("https://www.mantua.ai/markets"), "https://www.mantua.ai/markets");
    assert.equal(safeLink("https://explorer.arc.io/tx/0xabc"), "https://explorer.arc.io/tx/0xabc");
    assert.ok(safeLink("https://polymarket.com/event/x"));
    assert.ok(safeLink("https://www.espn.com/nfl/game/_/gameId/1"));
  });

  void it("leaves everything else as text", () => {
    for (const bad of [
      "http://polymarket.com/event/x", // not https
      "https://polymarket.com.evil.example/x", // look-alike suffix
      "https://evilpolymarket.com/x", // look-alike prefix
      "https://polymarket.com@evil.example/x", // credentials trick
      "https://evil.example/claim-your-usdc",
      "javascript:alert(1)",
      "not a url",
    ]) {
      assert.equal(safeLink(bad), null, bad);
    }
  });

  void it("venue cells accept only the venues", () => {
    assert.ok(safeLink("https://kalshi.com/markets/x", VENUE_HOSTS));
    assert.equal(safeLink("https://www.espn.com/x", VENUE_HOSTS), null);
  });
});

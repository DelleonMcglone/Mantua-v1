import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGammaEvent } from "./gamma.ts";

type Json = Record<string, unknown>;
const load = (): Json =>
  JSON.parse(
    readFileSync(new URL("../fixtures/polymarket/gamma-event.json", import.meta.url), "utf8"),
  ) as Json;
const markets = (e: Json): Json[] => e["markets"] as Json[];

void describe("parseGammaEvent (Task 012, recorded Gamma event)", () => {
  const parsed = parseGammaEvent(load());
  void it("reads the game: slug, kickoff, home and away from the teams' ordering", () => {
    assert.ok(parsed);
    assert.equal(parsed.eventId, "nfl-mia-buf-2026-11-22");
    assert.equal(parsed.startsAt, Date.parse("2026-11-22T18:00:00Z"));
    assert.deepEqual(parsed.home, { name: "Buffalo Bills", alias: "Bills" });
    assert.deepEqual(parsed.away, { name: "Miami Dolphins", alias: "Dolphins" });
  });
  void it("keeps moneyline, spread and total only: two contracts per market", () => {
    assert.ok(parsed);
    assert.equal(parsed.contracts.length, 6);
    assert.deepEqual(
      [...new Set(parsed.contracts.map((c) => c.marketKind))],
      ["moneyline", "spread", "total"],
    );
  });
  void it("each outcome token is a contract whose YES is that outcome", () => {
    assert.ok(parsed);
    const ml = parsed.contracts.filter((c) => c.marketKind === "moneyline");
    const ids = JSON.parse(String(markets(load())[0]?.["clobTokenIds"])) as string[];
    assert.deepEqual(
      ml.map((c) => [c.outcomeLabel, c.contractId]),
      [
        ["Dolphins", ids[0]],
        ["Bills", ids[1]],
      ],
    );
    assert.equal(ml[0]?.marketId, markets(load())[0]?.["conditionId"]);
    assert.equal(ml[0]?.status, "open");
    assert.equal(ml[0]?.tickSize, 0.01);
    assert.equal(ml[0]?.minOrderSize, 5);
    assert.match(ml[0]?.rawWording ?? "", /^In the upcoming NFL football game/);
  });
  void it("carries the line and the venue statistics", () => {
    assert.ok(parsed);
    const sp = parsed.contracts.find((c) => c.marketKind === "spread");
    const tt = parsed.contracts.find((c) => c.marketKind === "total");
    assert.equal(sp?.line, -1.5);
    assert.equal(tt?.line, 24.5);
    assert.deepEqual(parsed.contracts[0]?.stats, {
      volume24hUsd: 100,
      volumeTotalUsd: 5000,
      openInterest: null,
      tradeCount: null,
      liquidityUsd: 1000,
    });
  });
});

void describe("parseGammaEvent — status and malformed input", () => {
  void it("closed + resolved is settled; closed alone is closed; not accepting orders is paused", () => {
    const e = load();
    const [ml, sp, tt] = markets(e);
    Object.assign(ml, { closed: true, umaResolutionStatus: "resolved" });
    Object.assign(sp, { closed: true });
    Object.assign(tt, { acceptingOrders: false });
    const p = parseGammaEvent(e);
    assert.deepEqual(
      [...new Set(p?.contracts.map((c) => `${c.marketKind}:${c.status}`))],
      ["moneyline:settled", "spread:closed", "total:paused"],
    );
  });
  void it("a market without two outcomes and two tokens is skipped with a reason", () => {
    const e = load();
    Object.assign(markets(e)[0], { clobTokenIds: '["only-one"]' });
    const p = parseGammaEvent(e);
    assert.ok(p);
    assert.equal(p.contracts.filter((c) => c.marketKind === "moneyline").length, 0);
    assert.deepEqual(p.skipped, [
      { marketId: markets(e)[0]["conditionId"], reason: "not_two_way" },
    ]);
  });
  void it("an event without home/away teams is not a game", () => {
    const e = load();
    e["teams"] = [];
    assert.equal(parseGammaEvent(e), null);
  });
});

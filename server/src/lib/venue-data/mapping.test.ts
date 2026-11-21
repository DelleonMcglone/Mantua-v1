import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mapContract, reviewQueue } from "./mapping.ts";
import type { MatchGame } from "../odds/game-match.ts";
import { parseGammaEvent } from "./polymarket/gamma.ts";
import type { ApprovedTemplate } from "./templates.ts";
import type { VenueContract } from "./model.ts";
import { parseWording } from "./wording.ts";

const event = parseGammaEvent(
  JSON.parse(
    readFileSync(new URL("./fixtures/polymarket/gamma-event.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>,
);
if (!event) throw new Error("fixture");
const KICK = Date.parse("2026-11-22T18:00:00Z");
const GAMES: MatchGame[] = [
  { gameId: "2026_12_MIA_BUF", homeTeamKey: "nfl:BUF", awayTeamKey: "nfl:MIA", kickoffMs: KICK },
];
const pick = (kind: string, label: string): VenueContract => {
  const c = event.contracts.find((x) => x.marketKind === kind && x.outcomeLabel === label);
  if (!c) throw new Error(`${kind}/${label}`);
  return c;
};
const approve = (c: VenueContract, over: Partial<ApprovedTemplate> = {}): ApprovedTemplate => ({
  venue: "polymarket",
  marketKind: c.marketKind,
  templateId: parseWording(c.rawWording, {
    marketKind: c.marketKind,
    line: c.line,
    homeAlias: c.home.alias,
    awayAlias: c.away.alias,
  }).templateId,
  approvedOn: "2026-11-21",
  decision: "test",
  ...over,
});

void describe("mapContract — non-plain wording is never auto-mapped (Task 012)", () => {
  void it("moneyline with no approved template: review, with the game and outcome shown", () => {
    const r = mapContract(pick("moneyline", "Dolphins"), GAMES, []);
    assert.equal(r.status, "review");
    assert.deepEqual(r.reasons, ["non_plain_template_not_approved"]);
    assert.equal(r.canonicalGameId, "2026_12_MIA_BUF");
    assert.deepEqual(r.outcome, { kind: "winner", teamKey: "nfl:MIA" });
    assert.ok(r.flags.includes("tie_resolves_half"));
    assert.match(r.rawWording, /ends in a tie/);
  });
  void it("an approval for another market kind or venue does not count", () => {
    const c = pick("moneyline", "Bills");
    const r = mapContract(c, GAMES, [approve(c, { marketKind: "total" })]);
    assert.equal(r.status, "review");
  });
});

void describe("mapContract — approved templates map, with their flags kept", () => {
  void it("moneyline: each token maps to its own team", () => {
    const c = pick("moneyline", "Bills");
    const r = mapContract(c, GAMES, [approve(c)]);
    assert.equal(r.status, "mapped");
    assert.deepEqual(r.reasons, []);
    assert.deepEqual(r.outcome, { kind: "winner", teamKey: "nfl:BUF" });
  });
  void it("spread: the Bills token pays when Miami fails to win by 2", () => {
    const c = pick("spread", "Bills");
    const r = mapContract(c, GAMES, [approve(c)]);
    assert.equal(r.status, "mapped");
    assert.deepEqual(r.outcome, { kind: "spread", teamKey: "nfl:MIA", minMargin: 2, yes: "fail" });
  });
  void it("total: Over 24.5 pays on 25 or more; overtime_unstated stays flagged", () => {
    const c = pick("total", "Over");
    const r = mapContract(c, GAMES, [approve(c)]);
    assert.deepEqual(r.outcome, { kind: "total", threshold: 25, yes: "over" });
    assert.ok(r.flags.includes("overtime_unstated"));
  });
  void it("plain wording needs no approval", () => {
    const c = {
      ...pick("moneyline", "Bills"),
      rawWording:
        'This market will resolve to "Dolphins" if Dolphins win the game.\nThis market will resolve to "Bills" if Bills win the game.',
    };
    assert.equal(mapContract(c, GAMES, []).status, "mapped");
  });
});

void describe("mapContract — game identity problems go to review with a reason", () => {
  void it("no schedule game for the pair", () => {
    const r = mapContract(pick("moneyline", "Bills"), [], []);
    assert.equal(r.status, "review");
    assert.deepEqual(r.reasons, ["game_unmatched:no_schedule_game_in_window"]);
    assert.equal(r.canonicalGameId, null);
  });
  void it("a kickoff moved by more than an hour (postponement) is reviewed", () => {
    const moved: MatchGame[] = [{ ...GAMES[0], kickoffMs: KICK + 3 * 3_600_000 }];
    const c = pick("moneyline", "Bills");
    assert.deepEqual(mapContract(c, moved, [approve(c)]).reasons, ["kickoff_moved"]);
  });
  void it("unrecognized wording is reviewed even with the template approved elsewhere", () => {
    const c = pick("moneyline", "Bills");
    const odd = { ...c, rawWording: `${c.rawWording}\nOnly regulation time counts.` };
    const r = mapContract(odd, GAMES, [approve(c)]);
    assert.ok(r.reasons.includes("unrecognized_wording"));
  });
});

void describe("reviewQueue", () => {
  void it("lists only reviewed contracts, each with its raw text and reasons", () => {
    const c = pick("moneyline", "Bills");
    const q = reviewQueue([
      mapContract(c, GAMES, [approve(c)]),
      mapContract(pick("total", "Over"), GAMES, []),
    ]);
    assert.equal(q.length, 1);
    assert.equal(q[0]?.marketKind, "total");
    assert.match(q[0]?.rawWording ?? "", /combine to score/);
  });
});

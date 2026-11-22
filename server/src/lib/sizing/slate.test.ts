import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { paperPortfolio } from "./portfolio.ts";
import { CAPITAL, opp, quoteAt, settings, T } from "./size-fake.ts";
import { INDEPENDENCE_FLAG, sizeSlate } from "./slate.ts";

const pf = paperPortfolio(CAPITAL);
const game = (k: number, over = {}) =>
  opp({
    contractId: `c${String(k)}`,
    gameId: `g${String(k)}`,
    teamKey: `nfl:T${String(k)}`,
    ...over,
  });

void describe("sizeSlate (Task 018)", () => {
  void it("independent games within every limit are sized as on their own, ranked by conservative net EV per dollar", () => {
    const better = game(2, { at: quoteAt(0, { pCentral: 0.64, p25: 0.6 }) });
    const r = sizeSlate([game(1), better], pf, settings());
    assert.deepEqual(
      r.sized.map((x) => [x.contractId, x.contracts]),
      [
        ["c2", 1000],
        ["c1", 600],
      ],
    );
    assert.deepEqual([r.totals.scale, r.totals.dollars, r.leftOut], [1, 800, []]);
    assert.deepEqual(r.flags, [INDEPENDENCE_FLAG]);
  });
  void it("many positive opportunities: stakes are scaled down together to the total Kelly budget", () => {
    // five games at $300 each = $1,500 against a 10% budget of $1,000 → every stake × 2/3
    const r = sizeSlate(
      [1, 2, 3, 4, 5].map((k) => game(k)),
      pf,
      settings({ totalKellyBudget: 0.1 }),
    );
    assert.deepEqual(
      r.sized.map((x) => x.contracts),
      [400, 400, 400, 400, 400],
    );
    assert.deepEqual(
      [r.totals.dollars, r.totals.limit, r.totals.scale],
      [1000, "total Kelly budget", 0.6667],
    );
    assert.match(
      r.sized[0]?.bindingLimit ?? "",
      /^scaled by 0\.6667 to fit the slate's total Kelly budget \(was 600 contracts: sized by fractional Kelly/,
    );
  });
  void it("the day, week and NFL-exposure room and available capital limit the slate too; the tightest is named", () => {
    const r = sizeSlate([game(1), game(2)], pf, settings({ maxPctPerDay: 0.03 }));
    assert.deepEqual(
      [r.totals.limit, r.totals.dollars, r.sized.map((x) => x.contracts)],
      ["maximum per day", 300, [300, 300]],
    );
  });
  void it("a stake scaled under its minimum order is left out, with the reason", () => {
    const r = sizeSlate(
      [game(1), game(2, { minOrder: 500 })],
      pf,
      settings({ totalKellyBudget: 0.03 }),
    );
    assert.deepEqual(
      r.sized.map((x) => [x.contractId, x.contracts]),
      [["c1", 300]],
    );
    assert.match(
      r.leftOut[0]?.reason ?? "",
      /^scaled by 0\.5 to fit the slate's total Kelly budget: 300 contracts is under the minimum order/,
    );
  });
});

void describe("same game is one exposure", () => {
  void it("YES on one team and a contract paying the other team would offset: only the better one is recommended", () => {
    const bills = opp({
      contractId: "bills",
      gameId: "g1",
      teamKey: "nfl:BUF",
      at: quoteAt(0, { pCentral: 0.64, p25: 0.6 }),
    });
    const dolphins = opp({ contractId: "dolphins", gameId: "g1", teamKey: "nfl:MIA" });
    const r = sizeSlate([dolphins, bills], pf, settings());
    assert.deepEqual(
      r.sized.map((x) => x.contractId),
      ["bills"],
    );
    assert.deepEqual(r.leftOut, [
      {
        contractId: "dolphins",
        side: "yes",
        gameId: "g1",
        reason: "same game: would offset the recommended position on nfl:BUF",
      },
    ]);
  });
  void it("YES on a team and NO on its opponent, or the same outcome on two venues at different prices: one exposure, not doubled", () => {
    const yes = opp({ contractId: "bills-yes", venue: "polymarket" });
    const cheaper = opp({
      contractId: "bills-other",
      venue: "other",
      at: quoteAt(0, { pCentral: 0.64, p25: 0.6 }),
    });
    const no = opp({ contractId: "dolphins-no", side: "no" });
    const r = sizeSlate([yes, cheaper, no], pf, settings());
    assert.deepEqual(
      r.sized.map((x) => x.contractId),
      ["bills-other"],
    );
    assert.equal(r.leftOut.length, 2);
    assert.ok(
      r.leftOut.every((x) =>
        /^same game and outcome as bills-other on other: one exposure/.test(x.reason),
      ),
    );
  });
  void it("a position already held decides the side: a new one on the other team is offsetting", () => {
    const holding = paperPortfolio(CAPITAL, [
      {
        contractId: "bills",
        gameId: "g1",
        teamKey: "nfl:BUF",
        contracts: 100,
        costUsd: 50,
        openedAt: T - 3_600_000,
      },
    ]);
    const r = sizeSlate([opp({ contractId: "dolphins", teamKey: "nfl:MIA" })], holding, settings());
    assert.deepEqual(
      [r.sized, r.leftOut[0]?.reason],
      [[], "would offset the position already held on nfl:BUF in this game"],
    );
  });
  void it("zero-size opportunities are listed with their own reason; an empty slate is empty", () => {
    const r = sizeSlate(
      [game(1, { at: quoteAt(0, { label: "no approved signal" }) })],
      pf,
      settings(),
    );
    assert.deepEqual(
      r.leftOut.map((x) => x.reason),
      ['the EV label is "no approved signal": only "positive" is sized'],
    );
    assert.deepEqual(sizeSlate([], pf, settings()).sized, []);
  });
  void it("settings changed mid-slate: the slate carries the version it was sized under", () => {
    assert.equal(sizeSlate([game(1)], pf, settings()).settingsVersion, 7);
  });
});

void describe("recommendations only", () => {
  void it("no sizing file places, signs or prepares an order, or reaches a wallet or a venue's trading API", () => {
    const dir = new URL("./", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    assert.ok(files.length >= 8);
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const banned of [
        "placeOrder",
        "createOrder",
        "postOrder",
        "signTypedData",
        "sendTransaction",
        "privateKey",
        "wallet",
        "fetch(",
      ])
        assert.ok(!src.includes(banned), `${f} mentions ${banned}`);
    }
  });
});

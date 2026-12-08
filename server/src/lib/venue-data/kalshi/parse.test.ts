import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CHI_MIA,
  JAX_DEN,
  KICK_CHI_MIA,
  KICK_JAX_DEN,
  OPEN_MARKETS,
  SCHEDULE,
  bookBody,
  market,
} from "./fake.ts";
import { complement, kalshiBook, kalshiContracts, resultOf, statusOf } from "./parse.ts";

void describe("kalshiContracts — Kalshi's team markets as moneyline contracts", () => {
  const cs = kalshiContracts(OPEN_MARKETS, SCHEDULE);

  void it("pairs each event's two markets, away then home, and leaves out games not on the schedule", () => {
    assert.deepEqual(
      cs.map((c) => c.contractId),
      [`${CHI_MIA}-CHI`, `${CHI_MIA}-MIA`, `${JAX_DEN}-JAX`, `${JAX_DEN}-DEN`],
    );
  });
  void it("takes the kickoff from the schedule, by both teams and the Eastern date", () => {
    const chi = cs[0];
    const jax = cs[2];
    assert.equal(cs.length, 4);
    assert.equal(chi.startsAt, KICK_CHI_MIA);
    // A Monday-night game is the 15th in UTC and the 14th in the ticker.
    assert.equal(jax.startsAt, KICK_JAX_DEN);
    assert.deepEqual([chi.away.name, chi.home.name], ["Chicago Bears", "Miami Dolphins"]);
    // JAX on Kalshi is JAC on Mantua's schedule; the name reads back to the same team.
    assert.equal(jax.away.name, "Jacksonville Jaguars");
    assert.equal(jax.away.alias, "JAX");
  });
  void it("a contract carries its wording, status, tick and open interest", () => {
    const chi = cs[0];
    assert.ok(chi);
    assert.equal(chi.venue, "kalshi");
    assert.equal(chi.marketKind, "moneyline");
    assert.equal(chi.outcomeLabel, "Chicago");
    assert.match(chi.rawWording, /If Chicago wins the game[\s\S]*tie/);
    assert.equal(chi.status, "open");
    assert.equal(chi.tickSize, 0.01);
    assert.equal(chi.stats.openInterest, 800);
    assert.ok(chi.quotedSpread !== null && Math.abs(chi.quotedSpread - 0.02) < 1e-9);
    assert.equal(chi.result, null);
  });
  void it("a game on the wrong Eastern date is not placed on the schedule", () => {
    const wrong = [
      market("KXNFLGAME-26DEC12CHIMIA", "CHI", "Chicago"),
      market("KXNFLGAME-26DEC12CHIMIA", "MIA", "Miami"),
    ];
    assert.equal(kalshiContracts(wrong, SCHEDULE).length, 0);
  });
  void it("an event with one market, or teams that do not spell the ticker, is left out", () => {
    assert.equal(kalshiContracts([market(CHI_MIA, "CHI", "Chicago")], SCHEDULE).length, 0);
    const odd = [market(CHI_MIA, "CHI", "Chicago"), market(CHI_MIA, "BUF", "Buffalo")];
    assert.equal(kalshiContracts(odd, SCHEDULE).length, 0);
  });
});

void describe("statuses and settlement", () => {
  void it("Kalshi's statuses fall into the model's four", () => {
    assert.deepEqual(
      [
        "active",
        "initialized",
        "inactive",
        "closed",
        "determined",
        "disputed",
        "amended",
        "finalized",
      ].map(statusOf),
      ["open", "paused", "paused", "closed", "closed", "closed", "closed", "settled"],
    );
  });
  void it("the YES settlement value is yes, no or half (a tie); none before it is set", () => {
    assert.equal(resultOf({ settlement_value_dollars: "1.0000" }), "yes");
    assert.equal(resultOf({ settlement_value_dollars: "0.0000" }), "no");
    assert.equal(resultOf({ settlement_value_dollars: "0.5000" }), "half");
    assert.equal(resultOf({ settlement_value_dollars: null }), null);
    assert.equal(resultOf({}), null);
  });
  void it("a finalized market's result rides on its contract", () => {
    const done = [
      market(CHI_MIA, "CHI", "Chicago", {
        status: "finalized",
        settlement_value_dollars: "0.5000",
      }),
      market(CHI_MIA, "MIA", "Miami", { status: "finalized", settlement_value_dollars: "0.5000" }),
    ];
    const cs = kalshiContracts(done, SCHEDULE);
    assert.deepEqual(
      cs.map((c) => [c.status, c.result]),
      [
        ["settled", "half"],
        ["settled", "half"],
      ],
    );
  });
});

void describe("kalshiBook — bids on both sides into one YES book", () => {
  void it("1 − q exactly, at the venue's own decimals", () => {
    assert.equal(complement("0.4400"), "0.5600");
    assert.equal(complement("0.01"), "0.99");
    assert.equal(complement("0.123456"), "0.876544");
    assert.equal(complement("1"), "0");
    assert.equal(complement("0"), "1");
    assert.equal(complement("1.5"), null);
    assert.equal(complement("abc"), null);
  });
  void it("YES bids as posted; YES asks are the NO bids turned around; best first", () => {
    const body = bookBody(
      [
        ["0.4200", "50.00"],
        ["0.4400", "12.50"],
      ],
      [
        ["0.5200", "30.00"],
        ["0.5400", "7.00"],
      ],
    );
    const s = kalshiBook(`${CHI_MIA}-CHI`, body, 1_000, 0.01);
    assert.ok(s);
    assert.deepEqual(
      s.book.bids.map((l) => [l.price.native, l.sizeContracts]),
      [
        ["0.4400", 12.5],
        ["0.4200", 50],
      ],
    );
    assert.deepEqual(
      s.book.asks.map((l) => [l.price.native, l.sizeContracts, l.sizeUsd]),
      [
        ["0.4600", 7, 3.22],
        ["0.4800", 30, 14.4],
      ],
    );
    assert.deepEqual([s.venueTs, s.receivedAt, s.seq, s.tickSize], [1_000, 1_000, null, 0.01]);
    assert.match(s.hash ?? "", /^computed:[0-9a-f]{16}$/);
  });
  void it("the computed hash changes with the book and only with it", () => {
    const a = kalshiBook("T", bookBody([["0.40", "1.00"]], [["0.58", "1.00"]]), 1, null);
    const b = kalshiBook("T", bookBody([["0.40", "1.00"]], [["0.58", "1.00"]]), 2, null);
    const c = kalshiBook("T", bookBody([["0.40", "2.00"]], [["0.58", "1.00"]]), 3, null);
    assert.equal(a?.hash, b?.hash);
    assert.notEqual(a?.hash, c?.hash);
  });
  void it("an empty book is a book; a malformed body or level is not", () => {
    assert.deepEqual(kalshiBook("T", bookBody([], []), 1, null)?.book, { bids: [], asks: [] });
    assert.equal(kalshiBook("T", { orderbook: { yes: [] } }, 1, null), null);
    assert.equal(kalshiBook("T", bookBody([["0.40", "x"]], []), 1, null), null);
    assert.equal(kalshiBook("T", bookBody([], [["1.40", "1.00"]]), 1, null), null);
  });
});

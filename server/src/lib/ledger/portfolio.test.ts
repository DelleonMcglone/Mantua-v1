import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { CAPITAL, opp, settings } from "../sizing/size-fake.ts";
import { sizeOne } from "../sizing/size.ts";
import { assertReadOnly, credentialFromEnv, refusedSecret } from "./access.ts";
import { balancesAt, totalsByType } from "./balances.ts";
import { eventsFrom, outsidePositions } from "./ingest.ts";
import { buy, ev, fee, HOUR, LIVE, PAPER, T0 } from "./ledger-fake.ts";
import { markPosition, riskValue, type MarkInput, type Quote } from "./mark.ts";
import { ledgerPortfolio } from "./portfolio-state.ts";
import { held, positionsAt } from "./positions.ts";
import { reconcile } from "./reconcile.ts";
import type { LedgerEvent, NewEvent } from "./types.ts";
import { fixtureReader, NO_APPROVED_READER, readerFor, type VenueRecord } from "./venue-report.ts";

const END = T0 + 1_000 * HOUR;
const TOL = { cash: 0.01, quantity: 0.0001 };
const stored = (events: NewEvent[], from = 500): LedgerEvent[] =>
  events.map((e, k) => ({ ...e, id: from + k, recordedAt: e.venueTime }));
const row = (
  over: Partial<VenueRecord> & Pick<VenueRecord, "recordId" | "kind" | "amount">,
): VenueRecord => ({
  contractId: null,
  quantity: null,
  price: null,
  forRecordId: null,
  side: null,
  time: T0 + HOUR,
  ...over,
});

void describe("marking a position (Task 022)", () => {
  const position = held(positionsAt([buy("c1", 100, 0.5), fee("c1", "buy", -0.5)], END)).at(0);
  assert.ok(position);
  const quote: Quote = { at: END - 60_000, mid: 0.6, proceeds: 58, filled: 100, fee: 0.6 };
  const input = (over: Partial<MarkInput> = {}): MarkInput => ({
    position,
    asOf: END,
    marketStatus: "open",
    stale: false,
    staleReasons: [],
    quote,
    lastGood: null,
    payout: null,
    ...over,
  });
  void it("mid value and exit value, by hand; the exit value is the one used for risk", () => {
    // mid 100 × 0.6 = 60; exit 58 received − 0.6 fee = 57.4
    const m = markPosition(input());
    assert.deepEqual(
      [m.stale, m.current?.midValue, m.current?.exitValue, m.current?.exitComplete],
      [false, 60, 57.4, true],
    );
    assert.deepEqual(riskValue(m), { value: 57.4, stale: false, at: END - 60_000 });
    // bids that take only part of the position
    assert.equal(
      markPosition(input({ quote: { ...quote, filled: 40, proceeds: 23 } })).current?.exitComplete,
      false,
    );
  });
  void it("stale data, a paused or closed market, or no book: never a current value, only the last good one with its time", () => {
    const last = { ...quote, at: END - 3 * HOUR };
    for (const over of [
      { stale: true, staleReasons: ["feed_not_confirmed"] },
      { marketStatus: "paused" as const },
      { marketStatus: "closed" as const },
      { quote: null },
    ]) {
      const m = markPosition(input({ ...over, lastGood: last }));
      assert.deepEqual(
        [m.stale, m.current, m.lastGood?.exitValue, m.lastGood?.at],
        [true, null, 57.4, END - 3 * HOUR],
      );
      assert.ok(m.staleReasons.length > 0);
      assert.deepEqual(riskValue(m), { value: 57.4, stale: true, at: END - 3 * HOUR });
    }
    assert.deepEqual(riskValue(markPosition(input({ stale: true }))), {
      value: null,
      stale: true,
      at: null,
    });
  });
  void it("after settlement the value is the payout", () => {
    const m = markPosition(input({ marketStatus: "settled", payout: 1, quote: null }));
    assert.deepEqual(
      [m.basis, m.stale, m.current?.exitValue, m.current?.midValue],
      ["settlement payout", false, 100, 100],
    );
    assert.equal(
      markPosition(input({ marketStatus: "settled", payout: 0.5 })).current?.exitValue,
      50,
    );
  });
});

void describe("venue history into the ledger (Task 022)", () => {
  const records = [
    row({ recordId: "d1", kind: "deposit", amount: 500, time: T0 }),
    row({ recordId: "t1", kind: "buy", contractId: "c1", quantity: 100, price: 0.5, amount: 50 }),
    row({
      recordId: "t2",
      kind: "sell",
      contractId: "c1",
      quantity: 40,
      price: 0.6,
      amount: 24,
      time: T0 + 2 * HOUR,
    }),
    row({
      recordId: "f2",
      kind: "fee",
      contractId: "c1",
      amount: 0.3,
      forRecordId: "t2",
      side: "sell",
      time: T0 + 2 * HOUR,
    }),
    row({
      recordId: "r1",
      kind: "settlement",
      contractId: "c1",
      quantity: 60,
      amount: 60,
      time: T0 + 9 * HOUR,
    }),
  ];
  const estimate = (q: number, p: number) => Math.round(q * 0.05 * p * (1 - p) * 1e5) / 1e5;
  void it("each row becomes one event with the venue's record id; a fill with no fee row gets an estimated fee", () => {
    const events = eventsFrom(LIVE, records, [], estimate);
    assert.deepEqual(
      events.map((e) => [e.type, e.amount, e.venueRecordId, e.estimated, e.source]),
      [
        ["deposit", 500, "d1", false, "venue"],
        ["fill", -50, "t1", false, "venue"],
        // 100 × 0.05 × 0.5 × 0.5 = 1.25, estimated
        ["fee", -1.25, "t1:fee-estimate", true, "venue"],
        ["fill", 24, "t2", false, "venue"],
        ["fee", -0.3, "f2", false, "venue"],
        ["settlement", 60, "r1", false, "venue"],
      ],
    );
    assert.equal(eventsFrom(LIVE, records, []).filter((e) => e.estimated).length, 0);
  });
  void it("fees reported later: the estimate is reversed and the venue's fee appended, once", () => {
    const ledger = stored(eventsFrom(LIVE, records, [], estimate));
    const late = row({
      recordId: "f1",
      kind: "fee",
      contractId: "c1",
      amount: 1.4,
      forRecordId: "t1",
      side: "buy",
      time: T0 + 3 * HOUR,
    });
    const fix = eventsFrom(LIVE, [late], ledger, estimate);
    const est = ledger.find((e) => e.estimated);
    assert.deepEqual(
      fix.map((e) => [e.type, e.amount, e.reverses, e.estimated, e.venueRecordId]),
      [
        ["fee", 1.25, est?.id, true, null],
        ["fee", -1.4, null, false, "f1"],
      ],
    );
    // once replaced, the same fee row adds only itself (the store then skips it as recorded)
    const after = [...ledger, ...stored(fix, 900)];
    assert.deepEqual(
      eventsFrom(LIVE, [late], after, estimate).map((e) => e.venueRecordId),
      ["f1"],
    );
  });
  void it("a position opened outside Mantua is added from the venue's report, with source venue and a note", () => {
    const report = {
      fetchedAt: END,
      cash: 0,
      lockedInOrders: null,
      positions: [
        { contractId: "c9", quantity: 30, averagePrice: 0.4 },
        { contractId: "c8", quantity: 5, averagePrice: null },
      ],
    };
    const added = outsidePositions(LIVE, report, []);
    assert.deepEqual(
      added.map((e) => [e.type, e.side, e.contractId, e.quantity, e.price, e.amount, e.source]),
      [["fill", "buy", "c9", 30, 0.4, -12, "venue"]],
    );
    assert.match(added.at(0)?.note ?? "", /^opened outside Mantua/);
  });
});

void describe("reconciliation (Task 022)", () => {
  const dep = ev({ type: "deposit", amount: 1000 });
  const b = buy("c1", 100, 0.5);
  const f = fee("c1", "buy", -1.25, { estimated: true });
  const events = [dep, b, f];
  const derived = (closed = new Set<string>()) => ({
    balances: balancesAt(PAPER, events, END, { closed }),
    positions: positionsAt(events, END, closed),
  });
  const report = (cash: number, positions: { contractId: string; quantity: number }[]) => ({
    fetchedAt: END,
    cash,
    lockedInOrders: null,
    positions: positions.map((p) => ({ ...p, averagePrice: null })),
  });
  const run = (
    cash: number,
    positions: { contractId: string; quantity: number }[],
    closed = new Set<string>(),
  ) => {
    const d = derived(closed);
    return reconcile(d.balances, d.positions, events, report(cash, positions), TOL);
  };
  void it("matching numbers, and differences inside the tolerance, raise nothing", () => {
    assert.deepEqual(run(948.75, [{ contractId: "c1", quantity: 100 }]), []);
    assert.deepEqual(run(948.755, [{ contractId: "c1", quantity: 100.00005 }]), []);
  });
  void it("each mismatch is an issue with both values, the likely cause and the events involved", () => {
    const fees = run(948.6, [{ contractId: "c1", quantity: 100 }]).at(0);
    assert.deepEqual(
      [fees?.kind, fees?.derived, fees?.reported, fees?.difference, fees?.eventIds],
      ["cash", 948.75, 948.6, 0.15, [f.id]],
    );
    assert.match(fees?.likelyCause ?? "", /^fee difference/);
    assert.match(
      run(1448.75, [{ contractId: "c1", quantity: 100 }]).at(0)?.likelyCause ?? "",
      /^missing event: a deposit, withdrawal or fee/,
    );
    const qty = run(948.75, [{ contractId: "c1", quantity: 60 }]).at(0);
    assert.deepEqual(
      [qty?.kind, qty?.contractId, qty?.difference, qty?.eventIds],
      ["position", "c1", 40, [b.id, f.id]],
    );
    assert.match(qty?.likelyCause ?? "", /a fill is missing/);
    assert.match(
      run(948.75, [
        { contractId: "c1", quantity: 100 },
        { contractId: "c7", quantity: 20 },
      ]).at(0)?.likelyCause ?? "",
      /opened outside Mantua/,
    );
    const paid = run(1048.75, [], new Set(["c1"]));
    assert.match(paid.find((i) => i.kind === "position")?.likelyCause ?? "", /^settlement timing/);
    assert.match(paid.find((i) => i.kind === "cash")?.likelyCause ?? "", /^settlement timing/);
  });
  void it("no reader is approved, and a venue outage is an error the caller records, not an issue", async () => {
    assert.equal(readerFor("polymarket"), null);
    assert.match(NO_APPROVED_READER, /no venue account reader is approved/);
    await assert.rejects(
      fixtureReader({ report: report(0, []), fail: "503 from the venue" }).report(),
      /503/,
    );
  });
});

void describe("PortfolioState from the ledger (Task 022)", () => {
  const events = [
    ev({ type: "deposit", amount: CAPITAL }),
    buy("c1", 400, 0.5),
    fee("c1", "buy", -4),
  ];
  const info = new Map([["c1", { gameId: "g1", teamKey: "nfl:BUF" }]]);
  const state = () => {
    const r = ledgerPortfolio(
      "paper",
      [balancesAt(PAPER, events, END)],
      held(positionsAt(events, END)),
      info,
    );
    assert.ok(r.ok);
    return r;
  };
  void it("implements Task 018's interface: capital, available, positions, exposure, committed since", () => {
    const s = state().state;
    // cash 10000 − 200 − 4 = 9796; the position has no mark, so it counts at cost 204
    assert.deepEqual(
      [s.capitalUsd(), s.availableUsd(), s.exposureUsd(), s.positions().length],
      [CAPITAL, 9796, 204, 1],
    );
    assert.deepEqual(s.positions().at(0), {
      contractId: "c1",
      gameId: "g1",
      teamKey: "nfl:BUF",
      contracts: 400,
      costUsd: 204,
      openedAt: events[1]?.venueTime,
    });
    assert.equal(
      s.exposureUsd((p) => p.gameId === "other"),
      0,
    );
    assert.deepEqual([s.committedSince(0), s.committedSince(END)], [204, 0]);
    assert.deepEqual(state().staleMarks, ["c1"]);
  });
  void it("sizing gives the same answer on the ledger's state as on the paper state it replaces", () => {
    const s = state().state;
    const paper = paperPortfolio(s.capitalUsd(), s.positions());
    assert.deepEqual(sizeOne(opp(), s, settings()), sizeOne(opp(), paper, settings()));
    assert.deepEqual(
      sizeOne(opp({ gameId: "g1" }), s, settings()),
      sizeOne(opp({ gameId: "g1" }), paper, settings()),
    );
  });
  void it("an account replaced by a reset gives no capital; its position and order still count", () => {
    const fresh = { ...PAPER, id: "paper-new" };
    const balances = [
      balancesAt(PAPER, events, END, { archived: true }),
      balancesAt(fresh, [ev({ type: "deposit", amount: 5000, accountId: fresh.id })], END),
    ];
    const order = (orderId: string, accountId: string, cost: number) => ({
      orderId,
      accountId,
      contractId: "c1",
      contracts: 100,
      cost,
    });
    const r = ledgerPortfolio("paper", balances, held(positionsAt(events, END)), info, new Map(), {
      orders: [order("1", PAPER.id, 30), order("2", fresh.id, 50)],
      asOf: END,
    });
    assert.ok(r.ok);
    assert.deepEqual(
      [r.state.capitalUsd(), r.state.availableUsd(), r.state.exposureUsd(), r.outstandingUsd],
      [5000, 4950, 204 + 30 + 50, 80],
    );
    const t = totalsByType(balances, "paper");
    assert.deepEqual(
      [t.accounts, t.archivedAccounts, t.cashUsd, t.availableUsd],
      [2, 1, 5000, 5000],
    );
    assert.deepEqual(
      [t.byCurrency.at(0)?.cash, t.byCurrency.at(0)?.lockedInPositions],
      [5000, 204],
    );
  });
  void it("paper and live are never combined, and a stablecoin with no dollar rate cannot be sized on", () => {
    const live = balancesAt(
      LIVE,
      [ev({ type: "deposit", amount: 200, accountId: LIVE.id, currency: "USDC" })],
      END,
    );
    const mixed = ledgerPortfolio("paper", [balancesAt(PAPER, events, END), live], [], info);
    assert.deepEqual(
      [mixed.ok, mixed.ok ? "" : mixed.reason],
      [false, "live-1 is not a paper account"],
    );
    const unpriced = ledgerPortfolio("live", [live], [], info);
    assert.match(unpriced.ok ? "" : unpriced.reason, /^no dollar rate for USDC/);
  });
});

void describe("credentials and keys (Task 022)", () => {
  void it("a key that can do more than read, or cannot be shown to be read-only, is refused", () => {
    assert.doesNotThrow(() => {
      assertReadOnly(["read", "view_balances"]);
    });
    for (const p of [
      ["read", "trade"],
      ["withdrawals"],
      ["place_orders"],
      ["transfer"],
      ["full_access"],
    ])
      assert.throws(() => {
        assertReadOnly(p);
      }, /not read-only/);
    assert.throws(() => {
      assertReadOnly(null);
    }, /cannot be shown to be read-only/);
  });
  void it("private keys and seed phrases are never accepted, and an error never contains a credential", () => {
    const key = `0x${"ab".repeat(32)}`;
    const seed =
      "abandon ability able about above absent absorb abstract absurd abuse access accident";
    assert.match(refusedSecret(key) ?? "", /private key/);
    assert.match(refusedSecret(seed) ?? "", /seed phrase/);
    assert.equal(refusedSecret("0x52908400098527886E0F7030069857D2E4169EE7"), null);
    for (const secret of [key, seed]) {
      try {
        credentialFromEnv("VENUE_KEY", { VENUE_KEY: secret });
        assert.fail("accepted");
      } catch (e) {
        assert.ok(e instanceof Error && !e.message.includes(secret.slice(0, 20)));
      }
    }
    assert.throws(() => credentialFromEnv("VENUE_KEY", {}), /VENUE_KEY is not set/);
    assert.equal(
      credentialFromEnv("ADDR", { ADDR: "0x52908400098527886E0F7030069857D2E4169EE7" }).length,
      42,
    );
  });
});

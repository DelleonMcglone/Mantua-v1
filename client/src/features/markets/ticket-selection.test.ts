import assert from "node:assert/strict";
import test from "node:test";
import { scheduleTicket, ticketPrefill } from "./ticket-selection.ts";
import type { SlateEvent } from "./use-slate.ts";

const event: SlateEvent = {
  providerEventId: "a",
  startsAt: 100,
  status: "scheduled",
  liveOdds: true,
  home: { key: "h", name: "Home", abbreviation: "H" },
  away: { key: "a", name: "Away", abbreviation: "A" },
  marketPrices: { homeBps: 6000, awayBps: 4000 },
};
const draw = {
  ...event,
  providerEventId: "b",
  marketPrices: { homeBps: 4000, drawBps: 3000, awayBps: 3000 },
};

test("Close prefills stay on the exact event and side, including draws", () => {
  for (const side of [0, 1, 2] as const) {
    const link = { eventId: "b", direction: "sell", side, amount: "10.123456" } as const;
    assert.deepEqual(ticketPrefill(link, "b", side), {
      initialDirection: "sell",
      initialAmount: "10.123456",
    });
    assert.deepEqual(ticketPrefill(link, "a", side), {});
    assert.deepEqual(ticketPrefill(link, "b", side === 0 ? 1 : 0), {});
  }
  assert.deepEqual(ticketPrefill(undefined, "b", 0), {});
});

test("default selects the first tradable pool and skips references and closed games", () => {
  const reference = {
    ...event,
    liveOdds: false,
    referenceLine: { homeBps: 6000, awayBps: 4000, book: "Book" },
  };
  assert.deepEqual(scheduleTicket([reference, { ...event, status: "final" }, draw], null, true), {
    event: draw,
    side: 0,
  });
  assert.equal(scheduleTicket([draw], null, false), null);
  const { marketPrices: _, ...noMarket } = event;
  assert.equal(scheduleTicket([noMarket], null, true), null);
});

test("specific choices never fall through to another market or a nonexistent draw", () => {
  const choice = { eventId: "b", side: 2 } as const;
  assert.deepEqual(scheduleTicket([event, draw], choice, true), { event: draw, side: 2 });
  assert.equal(scheduleTicket([event], choice, true), null);
  assert.equal(scheduleTicket([event], { ...choice, eventId: "a" }, true), null);
  for (const status of ["postponed", "cancelled", "final", "unknown"]) {
    assert.equal(scheduleTicket([event, { ...draw, status }], choice, true), null);
  }
  assert.equal(scheduleTicket([{ ...draw, status: "in_progress" }], choice, true)?.side, 2);
});

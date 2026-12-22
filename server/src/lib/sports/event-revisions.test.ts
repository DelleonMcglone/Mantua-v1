import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { copyAt, eventContentHash, revisionsToWrite, type EventCopy } from "./event-revisions.ts";

const c = (o: Partial<EventCopy> = {}): EventCopy => ({
  eventId: "e1",
  provider: "espn",
  status: "final",
  homeScore: 24,
  awayScore: 17,
  startsAt: new Date("2026-12-13T18:00:00Z"),
  ...o,
});

void describe("event revisions (Track D1)", () => {
  void it("hashes only the tracked fields", () => {
    assert.equal(
      eventContentHash(c()),
      eventContentHash(c({ provider: "sportradar", sourceTime: new Date() })),
    );
    assert.notEqual(eventContentHash(c()), eventContentHash(c({ homeScore: 27 })));
    assert.match(eventContentHash(c()), /^[0-9a-f]{64}$/);
  });

  void it("writes a copy only when it differs from the latest revision, last copy of a batch wins", () => {
    const latest = new Map([["e1", eventContentHash(c())]]);
    assert.deepEqual(revisionsToWrite(latest, [c()]), []);
    const corrected = revisionsToWrite(latest, [c({ homeScore: 21 }), c({ homeScore: 27 })]);
    assert.equal(corrected.length, 1);
    assert.equal(corrected[0].homeScore, 27);
    // a game with no revision yet gets its first
    assert.equal(
      revisionsToWrite(new Map(), [
        c({ eventId: "e2", status: "scheduled", homeScore: null, awayScore: null }),
      ]).length,
      1,
    );
    // a value going back to an earlier copy is a new revision: only the latest is compared
    const back = new Map([["e1", eventContentHash(c({ homeScore: 27 }))]]);
    assert.equal(revisionsToWrite(back, [c()]).length, 1);
  });

  void it("answers what was known at a time, never looking ahead", () => {
    const revs = [
      { id: 1, observedAt: new Date("2026-12-13T21:00:00Z"), homeScore: 24 },
      { id: 2, observedAt: new Date("2026-12-14T09:00:00Z"), homeScore: 27 },
      { id: 3, observedAt: new Date("2026-12-14T09:00:00Z"), homeScore: 28 },
    ];
    assert.equal(copyAt(revs, new Date("2026-12-13T20:00:00Z")), null);
    assert.equal(copyAt(revs, new Date("2026-12-13T23:00:00Z"))?.homeScore, 24);
    assert.equal(copyAt(revs, new Date("2026-12-15T00:00:00Z"))?.homeScore, 28);
  });
});

void describe("revision availability", () => {
  void it("holds late arrivals and excludes unknown availability or invalid clocks", () => {
    const early = { id: 1, observedAt: new Date(10), availableAt: new Date(15) };
    const late = { id: 2, observedAt: new Date(20), availableAt: new Date(50) };
    const rows = [early, late, { id: 3, observedAt: new Date(30), availableAt: null }];
    assert.equal(copyAt(rows, new Date(40)), early);
    assert.equal(copyAt(rows, new Date(50)), late);
    assert.equal(copyAt(rows, new Date(NaN)), null);
  });
});

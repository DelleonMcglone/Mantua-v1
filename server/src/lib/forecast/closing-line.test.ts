import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CLOSING_GRACE_S,
  CLOSING_LEAD_S,
  closingBookFor,
  closingCandidates,
} from "./closing-line.ts";

const NOW = 1_800_000_000; // seconds
const ev = (id: string, startsAt: number, status = "scheduled") => ({
  providerEventId: id,
  startsAt,
  status,
  homeWinProbabilityBps: 6000,
});

void describe("closingCandidates", () => {
  void it("takes the last pre-kickoff tick and a just-started game, nothing further out or over", () => {
    const picked = closingCandidates(
      [
        ev("far", NOW + 3600),
        ev("soon", NOW + CLOSING_LEAD_S),
        ev("now", NOW),
        ev("started", NOW - CLOSING_GRACE_S, "in_progress"),
        ev("long-ago", NOW - CLOSING_GRACE_S - 1, "in_progress"),
        ev("done", NOW - 60, "final"),
      ],
      NOW * 1000,
    );
    assert.deepEqual(
      picked.map((e) => e.providerEventId),
      ["soon", "now", "started"],
    );
  });
});

void describe("closingBookFor (Task 089 — strict pre-kickoff cutoff)", () => {
  void it("before kickoff the feed's line is the closing book line", () => {
    assert.equal(closingBookFor(ev("soon", NOW + 60), NOW * 1000, 5500), 6000);
    assert.equal(closingBookFor(ev("soon", NOW + 60), NOW * 1000, null), 6000);
  });

  void it("at or after kickoff the feed's line is never used; the last pre-kickoff observation is, or nothing", () => {
    assert.equal(closingBookFor(ev("now", NOW), NOW * 1000, 5500), 5500);
    assert.equal(closingBookFor(ev("started", NOW - 300, "in_progress"), NOW * 1000, 5500), 5500);
    assert.equal(closingBookFor(ev("started", NOW - 300, "in_progress"), NOW * 1000, null), null);
  });

  void it("a feed without a line before kickoff records nothing rather than an older observation", () => {
    assert.equal(
      closingBookFor({ ...ev("soon", NOW + 60), homeWinProbabilityBps: null }, NOW * 1000, 5500),
      null,
    );
  });
});

/**
 * Task 044 (D-104) — the dispute window between the criteria gate and the
 * on-chain submit, exercised at the `executeResolution` seam with the
 * `DisputeWindowGate` port faked (the DB-backed gate is
 * `drizzleDisputeWindow`; its SQL is a thin guarded UPDATE).
 *
 * The legs, each its own test:
 *  - first pass that clears the gate OPENS the window: no submit, no log
 *    ink, an `opened` event;
 *  - a later pass inside the window parks (`awaiting`): no submit, no ink;
 *  - an operator hold parks even an elapsed window (`held`);
 *  - an elapsed, unheld, still-VERIFIED outcome submits, with the window
 *    stamped onto the log record and an `elapsed` event;
 *  - a DISPUTED confidence state refuses at the gate itself — the window
 *    never even gets consulted (`confidence_verified` rejection);
 *  - a zero window (tests/dev) opens-and-submits in one pass;
 *  - voids are window-exempt (B4-005);
 *  - no gate configured → legacy immediate-submit behaviour.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  executeResolution,
  planResolution,
  SECOND_SOURCE_MISSING,
  windowOutcome,
  type DisputeWindowEvent,
  type DisputeWindowGate,
  type DisputeWindowState,
  type ResolutionRecord,
  type ResolutionSubmitter,
} from "./resolution.ts";
import type { ProviderEvent, ProviderSlate } from "./provider.ts";
import { observationFor, nextConfidenceState } from "./resolution-confidence.ts";

const NOW = 1_800_000_000;
const WINDOW = 900;

/** The window key for the default event's outcome (home 27-20). */
const HOME_WINS = "winner:0";

function event(overrides: Partial<ProviderEvent> = {}): ProviderEvent {
  return {
    providerEventId: "401671789",
    league: "nfl",
    startsAt: NOW - 4 * 3600,
    status: "final",
    home: { providerId: "1", key: "nfl:KC", name: "KC Team", abbreviation: "KC" },
    away: { providerId: "2", key: "nfl:LV", name: "LV Team", abbreviation: "LV" },
    homeScore: 27,
    awayScore: 20,
    ...overrides,
  };
}

function slate(events: ProviderEvent[], fetchedAtMs = NOW * 1000): ProviderSlate {
  return { provider: "espn", league: "nfl", events, delayed: false, fetchedAt: fetchedAtMs };
}

function fakeSubmitter() {
  const calls: string[] = [];
  const submitter: ResolutionSubmitter = {
    signerAddress: () => "0xSIGNER",
    freeze: () => {
      calls.push("freeze");
      return Promise.resolve(null);
    },
    resolve: (auth) => {
      calls.push(`resolve:${String(auth.outcome)}`);
      return Promise.resolve(`0xtx-${String(calls.length)}`);
    },
    void: () => {
      calls.push("void");
      return Promise.resolve(`0xtx-${String(calls.length)}`);
    },
  };
  return { submitter, calls };
}

function fakeLog() {
  const records: ResolutionRecord[] = [];
  return {
    records,
    log: { record: (r: ResolutionRecord) => (records.push(r), Promise.resolve()) },
  };
}

/** In-memory gate mirroring drizzleDisputeWindow's contract: `open` is
 *  idempotent and immediately visible to `stateFor`. */
function fakeGate(windowSeconds: number, preloaded: Map<string, DisputeWindowState> = new Map()) {
  const states = new Map(preloaded);
  const opened: string[] = [];
  const gate: DisputeWindowGate = {
    windowSeconds,
    stateFor: (id) => states.get(id) ?? null,
    open(id, opensAt, closesAt, outcome) {
      opened.push(id);
      const prior = states.get(id);
      if (prior?.outcome !== outcome) {
        states.set(id, {
          opensAt,
          closesAt,
          outcome,
          heldAt: prior?.heldAt ?? null,
          holdNote: prior?.holdNote ?? null,
        });
      }
      return Promise.resolve();
    },
  };
  return { gate, opened, states };
}

function collectEvents() {
  const events: DisputeWindowEvent[] = [];
  return { events, onWindowEvent: (e: DisputeWindowEvent) => void events.push(e) };
}

void describe("executeResolution — D-104 dispute window", () => {
  void it("first pass that clears the gate opens the window: no submit, no ink", async () => {
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter, calls } = fakeSubmitter();
    const { records, log } = fakeLog();
    const { gate, opened } = fakeGate(WINDOW);
    const { events: seen, onWindowEvent } = collectEvents();

    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
      onWindowEvent,
    });

    // One window per game outcome, even with two markets in the pair.
    assert.equal(opened.length, 1);
    assert.equal(summary.windowsOpened, 1);
    // The pair's second market finds the just-opened window still pending.
    assert.equal(summary.awaitingWindow, 1);
    assert.equal(summary.resolved, 0);
    assert.equal(summary.rejected.length, 0);
    assert.equal(records.length, 0, "no log ink before the window elapses");
    assert.ok(!calls.some((c) => c.startsWith("resolve")), "nothing submitted on-chain");
    assert.equal(seen.filter((e) => e.kind === "opened").length, 1);
    const openedEvt = seen.find((e) => e.kind === "opened");
    assert.ok(openedEvt);
    assert.equal(openedEvt.closesAt.getTime() - openedEvt.opensAt.getTime(), WINDOW * 1000);
  });

  void it("a pass inside the window parks: no submit, no ink", async () => {
    const opensAt = new Date((NOW - 300) * 1000);
    const closesAt = new Date((NOW - 300 + WINDOW) * 1000);
    const preloaded = new Map<string, DisputeWindowState>([
      ["401671789", { opensAt, closesAt, outcome: HOME_WINS, heldAt: null, holdNote: null }],
    ]);
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter, calls } = fakeSubmitter();
    const { records, log } = fakeLog();
    const { gate, opened } = fakeGate(WINDOW, preloaded);

    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
    });

    assert.equal(opened.length, 0, "an open window is never re-opened");
    assert.equal(summary.windowsOpened, 0);
    assert.equal(summary.awaitingWindow, 2, "both pair markets wait");
    assert.equal(summary.resolved, 0);
    assert.equal(records.length, 0);
    assert.ok(!calls.some((c) => c.startsWith("resolve")));
  });

  void it("an operator hold parks the outcome even after the window elapsed", async () => {
    const opensAt = new Date((NOW - 2 * WINDOW) * 1000);
    const closesAt = new Date((NOW - WINDOW) * 1000); // long elapsed
    const preloaded = new Map<string, DisputeWindowState>([
      [
        "401671789",
        {
          opensAt,
          closesAt,
          outcome: HOME_WINS,
          heldAt: new Date((NOW - 60) * 1000),
          holdNote: "suspicious final",
        },
      ],
    ]);
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter, calls } = fakeSubmitter();
    const { records, log } = fakeLog();
    const { gate } = fakeGate(WINDOW, preloaded);
    const { events: seen, onWindowEvent } = collectEvents();

    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
      onWindowEvent,
    });

    assert.equal(summary.heldByOperator, 2);
    assert.equal(summary.resolved, 0);
    assert.equal(records.length, 0);
    assert.ok(!calls.some((c) => c.startsWith("resolve")));
    const held = seen.filter((e) => e.kind === "held");
    assert.equal(held.length, 2);
    assert.equal(held[0].holdNote, "suspicious final");
  });

  void it("an elapsed, unheld, still-VERIFIED outcome submits with the window on the record", async () => {
    const opensAt = new Date((NOW - 2 * WINDOW) * 1000);
    const closesAt = new Date((NOW - WINDOW) * 1000);
    const preloaded = new Map<string, DisputeWindowState>([
      ["401671789", { opensAt, closesAt, outcome: HOME_WINS, heldAt: null, holdNote: null }],
    ]);
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter } = fakeSubmitter();
    const { records, log } = fakeLog();
    const { gate } = fakeGate(WINDOW, preloaded);
    const { events: seen, onWindowEvent } = collectEvents();

    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
      onWindowEvent,
    });

    assert.equal(summary.resolved, 2);
    assert.equal(summary.awaitingWindow, 0);
    assert.equal(summary.heldByOperator, 0);
    assert.equal(records.length, 2);
    for (const r of records) {
      assert.equal(r.method, "auto");
      assert.deepEqual(r.disputeWindow, { opensAt, closesAt });
    }
    assert.equal(seen.filter((e) => e.kind === "elapsed").length, 2);
  });

  void it("a DISPUTED confidence state refuses at the gate — the window is never consulted", async () => {
    const opensAt = new Date((NOW - 2 * WINDOW) * 1000);
    const closesAt = new Date((NOW - WINDOW) * 1000);
    const preloaded = new Map<string, DisputeWindowState>([
      ["401671789", { opensAt, closesAt, outcome: HOME_WINS, heldAt: null, holdNote: null }],
    ]);
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter, calls } = fakeSubmitter();
    const { records, log } = fakeLog();
    const { gate, opened } = fakeGate(WINDOW, preloaded);
    const { events: seen, onWindowEvent } = collectEvents();

    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      confidenceOf: () => "DISPUTED",
      disputeWindow: gate,
      onWindowEvent,
    });

    assert.equal(summary.resolved, 0);
    assert.equal(summary.rejected.length, 2);
    assert.ok(summary.rejected[0].failed.some((c) => c.name === "confidence_verified"));
    assert.equal(records.length, 0);
    assert.ok(!calls.some((c) => c.startsWith("resolve")));
    assert.equal(opened.length, 0);
    assert.equal(seen.length, 0, "no window events for a gate-refused outcome");
  });

  void it("a zero window (tests/dev) opens and submits in the same pass", async () => {
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter } = fakeSubmitter();
    const { records, log } = fakeLog();
    const { gate, opened } = fakeGate(0);
    const { events: seen, onWindowEvent } = collectEvents();

    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
      onWindowEvent,
    });

    assert.equal(opened.length, 1);
    assert.equal(summary.windowsOpened, 1);
    assert.equal(summary.resolved, 2);
    assert.equal(records.length, 2);
    assert.ok(seen.some((e) => e.kind === "opened"));
    assert.ok(seen.some((e) => e.kind === "elapsed"));
  });

  void it("review F-3: a void waits out the window, and an operator hold stops it", async () => {
    const plan = planResolution(slate([event({ status: "cancelled" })]), null, NOW);
    const { submitter, calls } = fakeSubmitter();
    const { records, log } = fakeLog();
    const { gate, opened, states } = fakeGate(WINDOW);

    const first = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
    });
    assert.equal(first.voided, 0, "the first pass only opens the window");
    assert.equal(opened.length, 1);
    assert.equal(calls.filter((c) => c === "void").length, 0);

    // An operator holds it: past the window, still nothing.
    const w = states.get("401547") ?? [...states.values()].at(0);
    assert.ok(w);
    for (const k of states.keys()) states.set(k, { ...w, heldAt: new Date(), holdNote: "check" });
    const held = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW + WINDOW + 1,
      disputeWindow: gate,
    });
    assert.equal(held.voided, 0);
    assert.equal(held.heldByOperator, 2);

    // Released: after the window, the void lands.
    for (const k of states.keys()) states.set(k, { ...w, heldAt: null, holdNote: null });
    const done = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW + WINDOW + 1,
      disputeWindow: gate,
    });
    assert.equal(done.voided, 2);
    assert.equal(records.length, 2);
  });

  void it("without a configured gate the legacy immediate-submit contract holds", async () => {
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter } = fakeSubmitter();
    const { records, log } = fakeLog();

    const summary = await executeResolution(plan, submitter, log, "espn", { nowSeconds: NOW });

    assert.equal(summary.resolved, 2);
    assert.equal(summary.windowsOpened, 0);
    assert.equal(summary.awaitingWindow, 0);
    assert.equal(summary.heldByOperator, 0);
    assert.equal(records.length, 2);
    assert.equal(records[0].disputeWindow, undefined);
  });
});

void describe("review F-4 — the dispute window belongs to the outcome", () => {
  void it("keys windows on the winner, and a void apart", () => {
    assert.equal(windowOutcome({ kind: "resolve", gameWinner: 0 }), "winner:0");
    assert.equal(windowOutcome({ kind: "resolve", gameWinner: 1 }), "winner:1");
    assert.equal(windowOutcome({ kind: "void" }), "void");
  });

  void it("a winner that flips after the window elapsed starts a fresh window", async () => {
    // Window opened for the home win and long elapsed.
    const opensAt = new Date((NOW - WINDOW - 600) * 1000);
    const closesAt = new Date((NOW - 600) * 1000);
    const { gate, states } = fakeGate(
      WINDOW,
      new Map([
        ["401671789", { opensAt, closesAt, outcome: HOME_WINS, heldAt: null, holdNote: null }],
      ]),
    );
    // The final is corrected: the away side won.
    const plan = planResolution(slate([event({ homeScore: 17, awayScore: 20 })]), null, NOW);
    const { submitter, calls } = fakeSubmitter();
    const { records, log } = fakeLog();
    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
    });
    assert.equal(summary.resolved, 0, "the new winner waits out its own window");
    assert.equal(summary.windowsOpened, 1);
    assert.equal(records.length, 0);
    assert.ok(!calls.some((c) => c.startsWith("resolve")));
    const w = states.get("401671789");
    assert.ok(w);
    assert.equal(w.outcome, "winner:1");
    assert.equal(w.closesAt.getTime(), (NOW + WINDOW) * 1000);
  });

  void it("an operator hold carries over the restart", async () => {
    const opensAt = new Date((NOW - WINDOW - 600) * 1000);
    const closesAt = new Date((NOW - 600) * 1000);
    const heldAt = new Date((NOW - 60) * 1000);
    const { gate, states } = fakeGate(
      0,
      new Map([
        ["401671789", { opensAt, closesAt, outcome: HOME_WINS, heldAt, holdNote: "check" }],
      ]),
    );
    const plan = planResolution(slate([event({ homeScore: 17, awayScore: 20 })]), null, NOW);
    const { submitter } = fakeSubmitter();
    const { records, log } = fakeLog();
    // Even with a zero window (elapsed at once), the hold stops the submit.
    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
    });
    assert.equal(summary.resolved, 0);
    assert.equal(records.length, 0);
    assert.equal(states.get("401671789")?.heldAt, heldAt);
  });

  void it("a window from before outcomes were recorded counts as different", async () => {
    const opensAt = new Date((NOW - WINDOW - 600) * 1000);
    const closesAt = new Date((NOW - 600) * 1000);
    const { gate } = fakeGate(
      WINDOW,
      new Map([["401671789", { opensAt, closesAt, outcome: null, heldAt: null, holdNote: null }]]),
    );
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter } = fakeSubmitter();
    const { log } = fakeLog();
    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
    });
    assert.equal(summary.resolved, 0);
    assert.equal(summary.windowsOpened, 1);
  });
});

void describe("review F-5 — a league with two feeds never settles on one", () => {
  const required = { secondaryRequired: true };

  void it("holds a resolve when the second feed is missing this pass", () => {
    const plan = planResolution(slate([event()]), null, NOW, undefined, required);
    assert.equal(plan.submissions.length, 0);
    assert.deepEqual(
      plan.held.map((h) => h.reason),
      [`corroboration single-source: ${SECOND_SOURCE_MISSING}`],
    );
    assert.equal(plan.assessments[0]?.policy, "dual-source");
  });

  void it("holds a void when the second feed is missing this pass", () => {
    const plan = planResolution(
      slate([event({ status: "cancelled" })]),
      null,
      NOW,
      undefined,
      required,
    );
    assert.equal(plan.submissions.length, 0);
    assert.deepEqual(
      plan.held.map((h) => h.reason),
      [SECOND_SOURCE_MISSING],
    );
  });

  void it("a pending review stays pending on such a pass", () => {
    const plan = planResolution(slate([event()]), null, NOW, undefined, required);
    const a = plan.assessments[0];
    assert.ok(a);
    const obs = observationFor(a.corroboration, a.policy, 0);
    assert.equal(obs.kind, "single_source_final");
    assert.equal(
      nextConfidenceState("PENDING_RECONCILIATION", obs).state,
      "PENDING_RECONCILIATION",
    );
    assert.notEqual(nextConfidenceState(null, obs).state, "VERIFIED");
  });

  void it("a league configured with one feed still settles on it", () => {
    const plan = planResolution(slate([event()]), null, NOW);
    assert.ok(plan.submissions.length > 0);
    assert.equal(plan.assessments[0]?.policy, "single-source");
  });
});

void describe("review F-14 — a hold set while the pass runs stops the submit", () => {
  void it("re-reads the hold right before submitting", async () => {
    const opensAt = new Date((NOW - WINDOW - 600) * 1000);
    const closesAt = new Date((NOW - 600) * 1000);
    const { gate } = fakeGate(
      WINDOW,
      new Map([
        ["401671789", { opensAt, closesAt, outcome: HOME_WINS, heldAt: null, holdNote: null }],
      ]),
    );
    // The preloaded view says no hold; the operator set one since.
    gate.heldNow = () => Promise.resolve(true);
    const plan = planResolution(slate([event()]), null, NOW);
    const { submitter, calls } = fakeSubmitter();
    const { records, log } = fakeLog();
    const summary = await executeResolution(plan, submitter, log, "espn", {
      nowSeconds: NOW,
      disputeWindow: gate,
    });
    assert.equal(summary.resolved, 0);
    assert.equal(records.length, 0);
    assert.ok(!calls.some((c) => c.startsWith("resolve")));
  });
});

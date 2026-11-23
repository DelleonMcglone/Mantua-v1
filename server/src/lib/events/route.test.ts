/**
 * Task 031 — every routing action, severity gating, the thesis check, and
 * proof that events cannot place or cancel orders or change model inputs.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { assess } from "../trade-quality/call.ts";
import { AS_OF, facts, rules } from "../trade-quality/facts-fake.ts";
import { statusSignals } from "./detect-status.ts";
import { feed, must, NOW, obs } from "./events-fake.ts";
import { marketSignals } from "./detect-market.ts";
import { unexplainedSignals } from "./detect-unexplained.ts";
import { mergeSignals } from "./merge.ts";
import { route, type RouteContext } from "./route.ts";
import { classify } from "./severity.ts";
import { S1 } from "./settings.ts";
import { checkThesis } from "./thesis-check.ts";
import { ACTION_KINDS } from "./types.ts";

const s = S1();
const event = (severityOver?: "low") => {
  const e = classify(
    must(mergeSignals(statusSignals([obs("out", NOW - 300_000)], new Map(), NOW, s), [], s)[0]),
    new Set(),
    new Map(),
    s,
    NOW,
  );
  return severityOver ? { ...e, severity: severityOver } : e;
};
const ctx: RouteContext = {
  calls: [
    { contractId: "tok-g1", side: "yes", gameId: "G1", call: "Actionable" },
    { contractId: "tok-g1b", side: "yes", gameId: "G1", call: "Wait" },
    { contractId: "tok-g2", side: "yes", gameId: "G2", call: "Wait" },
  ],
  previews: [
    { id: "PV-1", gameId: "G1", contractId: "tok-g1" },
    { id: "PV-2", gameId: "G2", contractId: "tok-g2" },
  ],
  theses: [
    { contractId: "tok-g1", side: "yes", gameId: "G1", state: "active" },
    { contractId: "tok-g1b", side: "yes", gameId: "G1", state: "invalidated" },
  ],
  positionGames: new Set(["G1"]),
};

test("an event re-assesses calls, fires waits, invalidates previews, checks theses and alerts positions on its game only", () => {
  const a = route(event(), ctx);
  const kinds = a.map((x) => `${x.kind}:${x.target}`);
  assert.deepEqual(kinds, [
    "invalidate_preview:PV-1",
    "reassess_call:tok-g1",
    "reassess_call:tok-g1b",
    "fire_wait:tok-g1b",
    "check_thesis:tok-g1",
    "position_alert:G1",
  ]);
  assert.ok(a.every((x) => x.gameId === "G1"));
});

test("a low-severity event only invalidates previews", () => {
  assert.deepEqual(
    route(event("low"), ctx).map((x) => x.kind),
    ["invalidate_preview"],
  );
});

test("price and unexplained moves update the game's information-timing flag", () => {
  const m = marketSignals([feed({ jumpTo: 0.47 })], [], NOW - 600_000, NOW, s);
  const e = classify(
    must(mergeSignals(unexplainedSignals(m, [], s), [], s)[0]),
    new Set(),
    new Map(),
    s,
    NOW,
  );
  const flag = route(e, { ...ctx, previews: [] }).find((x) => x.kind === "timing_flag");
  assert.equal(flag?.detail, "moved with no matching news or status");
});

test("routing has no order, cancel or model-input action, and no events module can reach one", () => {
  assert.deepEqual(
    [...ACTION_KINDS].filter((k) => /order|cancel|trade|input|probab|weight|setting/.test(k)),
    [],
  );
  const root = fileURLToPath(new URL(".", import.meta.url));
  const banned =
    /from "[^"]*(paper-trading\/(place|engine|tick|taker|resting)|preview\/confirm|ledger\/ingest|venues\/|agent-send|agent-swap|market-trade|strategy-execute|forecast\/|models\/|synthesis\/)/;
  for (const f of readdirSync(root).filter((x) => x.endsWith(".ts")))
    assert.doesNotMatch(readFileSync(join(root, f), "utf8"), banned, f);
});

test("the thesis check reads each monitoring item and invalidates on a Pass", () => {
  const f = facts({ data: { stale: true, staleReasons: ["book 90 s old"], qualityFlags: [] } });
  const watch = [
    { watch: "Market data", threshold: "stale", source: "Task 012", field: "facts.data.stale" },
    {
      watch: "EV label",
      threshold: "not positive",
      source: "Tasks 014–016",
      field: "facts.ev.label",
    },
    {
      watch: "Scenario x",
      threshold: "comes true",
      source: "Task 019",
      field: "facts.robustness.flips.0.scenario",
    },
  ];
  const c = checkThesis(watch, assess(f, rules()), f, AS_OF);
  assert.deepEqual(
    c.items.map((i) => i.state),
    ["met", "not met", "not checked automatically"],
  );
  const pass = facts({ signal: { ...facts().signal, approved: false } });
  const p = checkThesis(watch, assess(pass, rules()), pass, AS_OF);
  assert.equal(p.invalidated, true);
  assert.match(p.why ?? "", /now Pass/);
});

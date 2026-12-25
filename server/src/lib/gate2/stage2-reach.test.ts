/**
 * Task 029 — integrity checks 2 and 10 over every Stage 2 user-facing
 * path (the operator routes of Tasks 012–033 and every assistant tool),
 * by what each can load at runtime:
 *
 *  - shadow isolation: no path reaches a shadow store, except the
 *    operator metrics route, which reads only which model serves the slot
 *    (Task 010 monitoring code, allowed);
 *  - read-only live: no path reaches code that signs, sends or places
 *    anything (wallets, Circle, contract writes, venue order
 *    endpoints).
 *
 * The execution simulator (`external-exec-sim`) is held to the same second
 * check. It is reached from `routes/ops-preview.ts` and, for reading a
 * stored run, from the assistant's tools, only through `preview/routing.ts`
 * and its two parts (plan B3).
 *
 * Imports are read with the TypeScript parser (`parsed-code.ts`). This guards
 * against an import added by accident, not against code written to hide one.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { SHADOW_STORE_IMPORTS } from "../lifecycle/isolation.ts";
import { reachable } from "./import-graph.ts";
import { parseCode, parsedReach } from "./parsed-code.ts";

const SRC = resolve(import.meta.dirname, "..", "..");
const ENTRIES = [
  "routes/assistant.ts",
  "routes/decisions.ts",
  "routes/decisions-links.ts",
  "routes/events.ts",
  "routes/ops-contract-spec.ts",
  "routes/ops-metrics.ts",
  "routes/ops-preview.ts",
  "routes/ops-venue-data.ts",
  "routes/ops-portfolio.ts",
  "lib/assistant/tools.ts",
].map((f) => resolve(SRC, f));
const isDb = (f: string): boolean => /\/db\/(schema|client)/.test(f);
const graph = parsedReach(ENTRIES, isDb);
const at = (f: string) => relative(SRC, f);
const path = (f: string) => (graph.get(f) ?? []).map(at).join(" > ");

/** Modules that may hold a shadow identifier: the schema, and the isolation filter itself. */
const SHADOW_OK = /^(db\/|lib\/lifecycle\/isolation\.ts$)/;
/** The one allowed reach: operator metrics reading which model serves (Task 010 monitoring). */
const MONITORING = ["routes/ops-metrics.ts", "lib/lifecycle/slot-db.ts", "lib/lifecycle/store.ts"];

/** Code that signs, sends, places or moves anything real. */
const WRITES =
  /createWalletClient|sendTransaction|writeContract|signTypedData|privateKeyToAccount|executeContract|createContractExecutionTransaction|\/order["'`]|postOrder|cancelOrder|transferUsdc|x402Fetch|wrapFetchWithPayment/;

void describe("Stage 2 user-facing paths (Task 029, checks 2 and 10)", () => {
  it("covers every Stage 2 route and the assistant's tools", () => {
    assert.ok(graph.size > 100, `only ${String(graph.size)} modules reached`);
    for (const e of ENTRIES) assert.ok(graph.has(e), at(e));
  });

  it("reaches at least everything the shared pattern-based graph finds", () => {
    const missed = [...reachable(ENTRIES, isDb).keys()].filter((f) => !graph.has(f));
    assert.deepEqual(missed.map(at), []);
  });

  it("reaches no shadow store, except the operator's slot-serving status", () => {
    const leaks = [...graph.keys()].filter((f) => {
      if (SHADOW_OK.test(at(f))) return false;
      const text = readFileSync(f, "utf8");
      return SHADOW_STORE_IMPORTS.some((s) => text.includes(s));
    });
    assert.deepEqual(
      leaks.map((f) => path(f)),
      [MONITORING.join(" > ")],
    );
  });

  it("has teeth: the pattern finds the codebase's real writers, none of them reached", () => {
    for (const f of ["lib/circle/execute.ts", "lib/sports/markets-onchain.ts"]) {
      assert.match(readFileSync(resolve(SRC, f), "utf8"), WRITES, f);
      assert.ok(!graph.has(resolve(SRC, f)), `${f} is reached`);
    }
  });

  it("reaches no code that signs, sends, places or moves anything", () => {
    const writes = [...graph.keys()].filter((f) => WRITES.test(readFileSync(f, "utf8")));
    assert.deepEqual(
      writes.map((f) => path(f)),
      [],
    );
  });

  it("the execution simulator reaches no such code either, and Stage 2 reaches it only through the simulated routing of a preview", () => {
    const sim = parsedReach([resolve(SRC, "lib/external-exec-sim/index.ts")]);
    for (const f of [
      "lib/external-exec-sim/executor.ts",
      "lib/external-exec-sim/sim-venue.ts",
      "lib/exposure/check.ts",
      "lib/market-intel/equivalence.ts",
      "lib/risk/policy.ts",
    ])
      assert.ok(sim.has(resolve(SRC, f)), `${f} is not reached`);
    assert.deepEqual(
      [...sim.keys()].filter((f) => WRITES.test(readFileSync(f, "utf8"))).map(at),
      [],
    );
    const users = [...graph.keys()].filter(
      (f) =>
        !at(f).startsWith("lib/external-exec-sim/") &&
        parseCode(readFileSync(f, "utf8")).loads.some(
          (l) => !l.typeOnly && l.spec?.includes("external-exec-sim/"),
        ),
    );
    assert.deepEqual(users.map(at).sort(), [
      "lib/preview/routing-account.ts",
      "lib/preview/routing-view.ts",
      "lib/preview/routing.ts",
    ]);
    assert.ok(graph.has(resolve(SRC, "lib/external-exec-sim/executor.ts")));
  });

  it("has teeth: an order function planted behind the simulator's own imports is found", () => {
    const dir = mkdtempSync(join(tmpdir(), "stage2-reach-"));
    try {
      const entry = join(dir, "entry.ts");
      writeFileSync(join(dir, "deep.ts"), "export const a = (v) => v.cancelOrder(1);\n");
      for (const load of [
        'export { a } from "./deep.ts";',
        'import{a}from"./deep.ts";',
        'import /* it\'s */ { a } from "./deep.ts";',
        'import "./deep.ts";',
        "await import(`./deep.ts`);",
        'await import(/* c */ "./deep.ts");',
        'export type A = number\nimport { a } from "./deep.ts"',
      ]) {
        writeFileSync(entry, `${load}\n`);
        const hits = [...parsedReach([entry]).keys()].filter((f) =>
          WRITES.test(readFileSync(f, "utf8")),
        );
        assert.deepEqual(hits, [join(dir, "deep.ts")], load);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/**
 * Task 029 — integrity checks 2 and 10 over every Stage 2 user-facing
 * path (the operator routes of Tasks 012–033 and every assistant tool),
 * by what each can load at runtime:
 *
 *  - shadow isolation: no path reaches a shadow store, except the
 *    operator metrics route, which reads only which model serves the slot
 *    (Task 010 monitoring code, allowed);
 *  - read-only live: no path reaches code that signs, sends or places
 *    anything (wallets, Circle, x402, contract writes, venue order
 *    endpoints).
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { SHADOW_STORE_IMPORTS } from "../lifecycle/isolation.ts";
import { reachable } from "./import-graph.ts";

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
const graph = reachable(ENTRIES, (f) => /\/db\/(schema|client)/.test(f));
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
    for (const f of [
      "lib/circle/execute.ts",
      "lib/sports/markets-onchain.ts",
      "lib/x402-buyer.ts",
    ]) {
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
});

/**
 * Task 029 — the import graph walker: static imports, re-exports and
 * dynamic imports are followed transitively; type-only imports and
 * re-exports (erased at runtime) and package imports are not; a stop
 * module is reached without its own imports being followed.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { importsOf, reachable } from "./import-graph.ts";

const dir = mkdtempSync(join(tmpdir(), "gate2-graph-"));
const w = (name: string, text: string) => {
  mkdirSync(join(dir, name, ".."), { recursive: true });
  writeFileSync(join(dir, name), text);
  return join(dir, name);
};
const a = w("a.ts", 'import { b } from "./b.ts";\nimport z from "zod";\nexport * from "./c.ts";\n');
const b = w("b.ts", 'export const b = () => import("./lib/d.ts");\n');
const c = w(
  "c.ts",
  'import type { X } from "./lib/e.ts";\nimport { type Y, g } from "./g.ts";\nexport type { Z } from "./h.ts";\nexport const c = 1;\n',
);
const d = w("lib/d.ts", 'import { f } from "../f.ts";\n');
w("lib/e.ts", "export type X = 1;\n");
const f = w("f.ts", "export const f = 1;\n");
const g = w("g.ts", "export const g = 1;\nexport type Y = 1;\n");
w("h.ts", "export type Z = 1;\n");

void describe("import graph (Task 029)", () => {
  it("reads runtime imports, not type-only imports or packages", () => {
    assert.deepEqual(importsOf(a).sort(), [b, c].sort());
    assert.deepEqual(importsOf(b), [d]);
    assert.deepEqual(importsOf(c), [g]);
  });

  it("follows them transitively, with a path to each module", () => {
    const r = reachable([a]);
    assert.deepEqual([...r.keys()].sort(), [a, b, c, d, f, g].sort());
    assert.deepEqual(r.get(f), [a, b, d, f]);
  });

  it("reaches a stop module without following it", () => {
    const r = reachable([a], (x) => x === d);
    assert.ok(r.has(d));
    assert.ok(!r.has(f));
  });
});

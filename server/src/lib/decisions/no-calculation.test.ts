/**
 * Task 033 — the flow layer computes nothing: outside timing.ts no file in
 * lib/decisions does arithmetic or calls Math. Comments, strings and
 * template text are removed first, so only code is checked.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = import.meta.dirname;
const ALLOWED = new Set(["timing.ts"]);

/** @returns the code with comments, strings and template literal text removed */
export function codeOnly(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/.*$/gm, " ")
    .replace(/`(?:[^`\\$]|\\.|\$(?!\{))*`/g, '""')
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""')
    .replace(/\/(?![*/])(?:[^/\\\n[]|\\.|\[[^\]\n]*\])+\/[gimsuy]*/g, " RE ");
}

/** @returns the arithmetic found in code, e.g. "a - b" or "Math.round" */
export function arithmeticIn(code: string): string[] {
  const ops = code.match(/[\w)\]]\s*(?:[-+*/%]|\*\*)=?\s*[\w(.[]/g) ?? [];
  const math = code.match(/\bMath\.\w+/g) ?? [];
  return [...ops, ...math];
}

void describe("no new calculations in the flow layer (Task 033)", () => {
  it("finds arithmetic when it is there", () => {
    assert.deepEqual(arithmeticIn(codeOnly("const x = a - b;")), ["a - b"]);
    assert.deepEqual(arithmeticIn(codeOnly("const y = Math.round(z);")), ["Math.round"]);
    assert.deepEqual(arithmeticIn(codeOnly("const s = `${a} - ${b}`; // a + b")), []);
  });

  it("has none outside timing.ts", () => {
    const files = readdirSync(DIR).filter(
      (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !ALLOWED.has(f),
    );
    assert.ok(files.length >= 5);
    for (const f of files) {
      const found = arithmeticIn(codeOnly(readFileSync(join(DIR, f), "utf8")));
      assert.deepEqual(found, [], `${f} does arithmetic: ${found.join(", ")}`);
    }
  });
});

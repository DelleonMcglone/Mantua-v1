/**
 * SEC-019 — the client may read `import.meta.env` only by name
 * (`import.meta.env.VITE_X`). Vite replaces each named read with its value;
 * a read of the whole object (`import.meta.env`, `import.meta.env?.[k]`,
 * `(import.meta as …).env`) inlines EVERY `VITE_*` variable into the
 * bundle. Before SEC-019 two modules did that: a synthetic `VITE_*` canary
 * set at build time showed up in two shipped chunks.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dirname, "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

/** Every `import.meta.env` / `import.meta).env` occurrence not followed by `.NAME`. */
export function wholeEnvReads(code: string): string[] {
  const lines = code.split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l));
  const hits: string[] = [];
  for (const line of lines) {
    const re = /import\.meta(\s+as\s+[^)]*\))?\)?\??\.env(?!\.[A-Za-z_])/g;
    if (re.test(line)) hits.push(line.trim());
  }
  return hits;
}

void describe("SEC-019 — VITE_* values are read by name only", () => {
  void it("the detector catches whole-object reads and passes named ones", () => {
    assert.equal(wholeEnvReads("const v = import.meta.env.VITE_X;").length, 0);
    assert.equal(wholeEnvReads("if (import.meta.env.DEV) {}").length, 0);
    assert.equal(wholeEnvReads("const e = import.meta.env;").length, 1);
    assert.equal(wholeEnvReads("const e = import.meta.env?.[key];").length, 1);
    assert.equal(
      wholeEnvReads("(import.meta as { env?: Record<string, string> }).env ?? {}").length,
      1,
    );
    assert.equal(wholeEnvReads("// import.meta.env is only under Vite").length, 0);
  });

  void it("no client module reads import.meta.env as a whole object", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      for (const hit of wholeEnvReads(readFileSync(file, "utf8"))) {
        offenders.push(`${relative(SRC, file)}: ${hit}`);
      }
    }
    assert.deepEqual(offenders, []);
  });
});

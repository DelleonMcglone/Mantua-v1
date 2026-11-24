/**
 * Task 029 — the import graph of a set of entry files: every server
 * module they reach at runtime through relative static imports, re-exports
 * and dynamic imports (type-only imports are erased, so not followed). The gate uses it to prove what a user-facing path can
 * and cannot reach (shadow isolation, read-only live).
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const SPEC =
  /((?:import|export)\s[^"';]*?)from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
/** `import type …` and `export type …` are erased at runtime: nothing is loaded. */
const TYPE_ONLY = /^(?:import|export)\s+type\s/;

/**
 * @param file an absolute path to a .ts file
 * @returns the absolute paths of the relative modules it imports
 */
export function importsOf(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const out: string[] = [];
  for (const m of text.matchAll(SPEC)) {
    const groups: readonly (string | undefined)[] = m;
    if (TYPE_ONLY.test(groups[1] ?? "")) continue;
    const spec = groups[2] ?? groups[3] ?? "";
    if (!spec.startsWith(".")) continue;
    const p = resolve(dirname(file), spec);
    const found = [p, `${p}.ts`, `${p}/index.ts`].find((x) => x.endsWith(".ts") && existsSync(x));
    if (found) out.push(found);
  }
  return out;
}

/**
 * @param entries absolute paths to start from
 * @param stopAt modules whose imports are not followed (they are still reached)
 * @returns every module reachable from the entries, each with one path that reaches it
 */
export function reachable(
  entries: readonly string[],
  stopAt: (file: string) => boolean = () => false,
): Map<string, string[]> {
  const seen = new Map<string, string[]>(entries.map((e) => [e, [e]]));
  const queue = [...entries];
  while (queue.length) {
    const f = queue.shift() as string;
    if (stopAt(f)) continue;
    for (const g of importsOf(f)) {
      if (seen.has(g)) continue;
      seen.set(g, [...(seen.get(f) ?? []), g]);
      queue.push(g);
    }
  }
  return seen;
}

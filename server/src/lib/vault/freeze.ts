/**
 * Task 007 — freezing a model by its code. A frozen version is the
 * registry version plus a hash of every source file the model's entry
 * module imports, followed transitively (`import`, `import type`,
 * `export … from`; relative `.ts` paths only; tests excluded). Change any
 * file a model runs on and its version changes, so a bug fix during the
 * prospective window starts a new record and the old one is kept. The
 * families below are coarse on purpose: the nine Task 004–005 models run
 * through one pipeline, so a change to shared code restarts all nine.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const SPEC = /(?:import|export)\s[^"';]*?from\s+["'](\.{1,2}\/[^"']+\.ts)["']/g;

/**
 * @param entry absolute path of the entry module
 * @returns absolute paths of the entry and everything it imports, sorted
 */
export function importClosure(entry: string): string[] {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file) || file.endsWith(".test.ts")) return;
    seen.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(SPEC)) visit(resolve(dirname(file), m[1]));
  };
  visit(resolve(entry));
  return [...seen].sort();
}

/**
 * @param files absolute paths
 * @param root paths are hashed relative to it, so the hash does not depend on the checkout location
 * @returns sha256 hex over each file's relative path and content, in sorted order
 */
export function hashFiles(files: readonly string[], root: string): string {
  const h = createHash("sha256");
  for (const f of [...files].sort()) {
    h.update(relative(root, f));
    h.update("\0");
    h.update(readFileSync(f));
    h.update("\0");
  }
  return h.digest("hex");
}

/** @returns `<registry version>+<first 12 hex digits of the code hash>` */
export const frozenVersion = (registryVersion: string, codeHash: string): string =>
  `${registryVersion}+${codeHash.slice(0, 12)}`;

/** The two model families and the entry module each runs through. */
export const FAMILIES = {
  "task-004-005": "lib/models/model-series.ts",
  "task-003": "lib/benchmark/version-forecaster.ts",
} as const;

export type Family = keyof typeof FAMILIES;

/**
 * @param srcRoot absolute path of server/src
 * @returns the code hash of a family's import closure
 */
export const familyHash = (family: Family, srcRoot: string): string =>
  hashFiles(importClosure(join(srcRoot, FAMILIES[family])), srcRoot);

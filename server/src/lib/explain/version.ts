/**
 * Task 009 — the explanation logic's version: "exp-" plus the hash of its
 * own source files (lib/explain, tests excluded), recorded with the 008
 * synthesis version in every explanation, so a change to the rules is a
 * new version. Reads files only.
 */

import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { hashFiles } from "../vault/freeze.ts";

const DIR = resolve(import.meta.dirname);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : [];
  });
}

/** @returns "exp-<12 hex>" for the current explanation code */
export function explanationVersion(): string {
  return `exp-${hashFiles(sources(DIR).sort(), resolve(DIR, "..", "..")).slice(0, 12)}`;
}

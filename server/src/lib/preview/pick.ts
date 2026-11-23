/**
 * Task 028 — reading a number out of the source snapshot by its path. This
 * is the only way a preview gets a number: the value is the field at that
 * path, unchanged, so each shown number can be traced to its source and a
 * test can check that it was. Pure.
 */

import type { SourceSnapshot } from "./sources.ts";
import type { Num, Unit } from "./types.ts";

/**
 * @param obj the snapshot
 * @param path a dotted path ("atSize.quote.netEv", "risks.flips.0")
 * @returns the value there, or undefined when the path does not exist
 */
export function at(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/**
 * @param s the snapshot
 * @param path the source field
 * @param key the number's id in the preview
 * @param label what it is, for the screen and screen readers
 * @param unit how to read it
 * @param task the task whose module produced it
 * @param includes what it includes, where that matters
 * @throws when the field is neither a number nor null: a preview never invents one
 */
export function pick(
  s: SourceSnapshot,
  path: string,
  key: string,
  label: string,
  unit: Unit,
  task: string,
  includes?: string,
): Num {
  const v = at(s, path);
  if (v !== null && v !== undefined && typeof v !== "number")
    throw new Error(`preview: ${path} is not a number`);
  return {
    key,
    label,
    value: typeof v === "number" ? v : null,
    unit,
    source: { task, path },
    ...(includes ? { includes } : {}),
  };
}

/**
 * Task 010 — the input snapshot id: one hash of every input file a
 * recorder run read (name and bytes, in name order), stamped on every
 * forecast of that run, production and shadow alike, so a difference
 * between two models can never come from different data. Pure.
 */

import { createHash } from "node:crypto";

export interface InputFile {
  name: string;
  bytes: Buffer;
}

/** @returns "snap-" + the first 16 hex digits of the sha256 over the files */
export function snapshotId(files: readonly InputFile[]): string {
  const h = createHash("sha256");
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    h.update(f.name);
    h.update("\0");
    h.update(createHash("sha256").update(f.bytes).digest());
  }
  return `snap-${h.digest("hex").slice(0, 16)}`;
}

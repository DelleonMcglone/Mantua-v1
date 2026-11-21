/**
 * Task 010 — the input snapshot of one recorder run: the snapshot id of
 * every file in the data directory after the run's loads (the nflverse
 * files every model read), so every forecast of the run carries the same
 * id and two models' forecasts can be compared knowing their inputs were
 * identical. Reads files only.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { snapshotId } from "../lib/lifecycle/snapshot.ts";

export function dirSnapshot(dir: string): string {
  const files = readdirSync(dir)
    .filter((n) => statSync(join(dir, n)).isFile())
    .map((name) => ({ name, bytes: readFileSync(join(dir, name)) }));
  return snapshotId(files);
}

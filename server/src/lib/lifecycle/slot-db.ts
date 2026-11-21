/**
 * Task 010 — the process-wide reader of what the NFL win-probability slot
 * serves, backed by the lifecycle log and cached for 60 seconds
 * (slot-read.ts). One reader per process, so every request shares the
 * cache and the kill switch reaches every instance within a minute.
 */

import type { DB } from "../../db/client.ts";
import { createSlotReader, SLOT, type Serving } from "./slot-read.ts";
import { readServing } from "./store.ts";

let reader: (() => Promise<Serving>) | null = null;

export function productionSlotReader(db: DB): () => Promise<Serving> {
  reader ??= createSlotReader(() => readServing(db, SLOT));
  return reader;
}

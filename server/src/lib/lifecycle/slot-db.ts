/**
 * Task 010 — the process-wide reader of what the NFL win-probability slot
 * serves, backed by the lifecycle log and cached for 60 seconds
 * (slot-read.ts). One reader per process, so every request shares the
 * cache and the kill switch reaches every instance within a minute.
 */

import type { DB } from "../../db/client.ts";
import { replay } from "./events.ts";
import { scoreModelOf } from "./score-model.ts";
import { createSlotReader, SLOT, SLOT_TTL_MS, type Serving } from "./slot-read.ts";
import { readEvents, readServing } from "./store.ts";
import type { ModelRef } from "./types.ts";

let reader: (() => Promise<Serving>) | null = null;

export function productionSlotReader(db: DB): () => Promise<Serving> {
  reader ??= createSlotReader(() => readServing(db, SLOT));
  return reader;
}

let scoreCache: { value: ModelRef | null; at: number } | null = null;

/**
 * Beta iteration 5 — the registered version of the Mantua score model
 * (score-model.ts), from the lifecycle log, cached like the slot. A failed
 * read keeps the last known answer; with none yet there is no score, and
 * the slot's own answer is shown.
 */
export async function readScoreModel(db: DB, now: number = Date.now()): Promise<ModelRef | null> {
  if (scoreCache && now - scoreCache.at < SLOT_TTL_MS) return scoreCache.value;
  try {
    scoreCache = { value: scoreModelOf(replay(await readEvents(db, SLOT))), at: now };
    return scoreCache.value;
  } catch {
    return scoreCache?.value ?? null;
  }
}

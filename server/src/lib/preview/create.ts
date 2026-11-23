/**
 * Task 028 — `create_preview`, `refresh_preview` and abandoning one. A
 * preview is read from the sources at its moment, frozen with an id, an
 * expiry from the versioned settings and its source snapshot, and
 * recorded. A refresh makes a new preview from the old one's inputs (with
 * any edits: a new size, limit price or order type), lists what changed,
 * and records the old one's decision as edited or refreshed. Abandoning
 * records that decision. Nothing here places an order.
 */

import { randomUUID } from "node:crypto";
import type { DB } from "../../db/client.ts";
import { assemble } from "./assemble.ts";
import { changes } from "./freeze.ts";
import { previewSettingsAt, readPreviewSettings } from "./settings.ts";
import { readSources } from "./sources-read.ts";
import { decisionsOf, getPreview, insertDecision, insertPreview } from "./store.ts";
import type { Preview, PreviewInput } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param i the proposed trade
 * @param now unix ms
 * @param from the preview this one refreshes, when it is a refresh
 * @returns the recorded preview
 */
export async function createPreview(
  db: DB,
  i: PreviewInput,
  now: number,
  from: Preview | null = null,
): Promise<Preview> {
  if (!(i.size === null || i.size > 0))
    throw new Error("the size must be a positive number of contracts");
  const v = previewSettingsAt(readPreviewSettings(), now);
  const { snapshot, size, limitPrice } = await readSources(db, i, now, v.version);
  const p0 = assemble(snapshot, {
    id: `pv-${randomUUID()}`,
    createdAt: now,
    expiresAt: now + v.settings.expirySeconds * 1000,
    settingsVersion: v.version,
    input: { ...i, size, limitPrice },
    refreshedFrom: from?.id ?? null,
  });
  const p: Preview = { ...p0, changes: from ? changes(from, p0) : [] };
  await insertPreview(db, p, snapshot);
  return p;
}

/** @throws when the preview does not exist or was already decided */
async function open(db: DB, id: string) {
  const s = await getPreview(db, id);
  if (!s) throw new Error(`unknown trade preview ${id}`);
  const done = (await decisionsOf(db, id)).at(0);
  if (done) throw new Error(`the trade preview was already ${done.decision}`);
  return s;
}

/**
 * @param db the Drizzle client
 * @param id the preview to refresh
 * @param edits a new size, limit price or order type, when the user changed one
 * @param now unix ms
 * @returns the new preview, listing what changed
 */
export async function refreshPreview(
  db: DB,
  id: string,
  edits: Partial<Pick<PreviewInput, "size" | "limitPrice" | "kind">>,
  now: number,
): Promise<Preview> {
  const old = (await open(db, id)).preview;
  // a new size without a new limit price takes the default: the worst price for the new size
  const reset = "size" in edits && !("limitPrice" in edits) ? { limitPrice: null } : {};
  const input: PreviewInput = { ...old.input, ...reset, ...edits };
  const edited = (["size", "limitPrice", "kind"] as const).some(
    (k) => k in edits && edits[k] !== old.input[k],
  );
  const p = await createPreview(db, input, now, old);
  await insertDecision(db, {
    previewId: id,
    at: now,
    decision: edited ? "edited" : "refreshed",
    size: p.input.size,
    limitPrice: p.input.limitPrice,
    acknowledgements: {},
    reason: edited ? "the user changed the order" : "refreshed",
    nextPreviewId: p.id,
  });
  return p;
}

/** Record that the user left a preview without ordering. */
export async function abandonPreview(db: DB, id: string, now: number): Promise<void> {
  const p = (await open(db, id)).preview;
  await insertDecision(db, {
    previewId: id,
    at: now,
    decision: "abandoned",
    size: p.input.size,
    limitPrice: p.input.limitPrice,
    acknowledgements: {},
    reason: "abandoned by the user",
  });
}

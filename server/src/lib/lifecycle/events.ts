/**
 * Task 010 — the model lifecycle as an append-only event log. Model and
 * slot states are never stored separately: `replay` folds the events in
 * order and throws on any invalid one, so the log is both the audit trail
 * and the state. States: development → shadow → production → retired;
 * exactly one production model per slot, or none (market consensus). A
 * killed slot serves market consensus whatever its production model.
 * Pure.
 */

import type {
  Approval,
  LifecycleEvent,
  ModelEntry,
  ModelRef,
  ModelState,
  Replayed,
  SlotView,
} from "./types.ts";
import { MARKET_CONSENSUS } from "./types.ts";

export type {
  Approval,
  EventKind,
  LifecycleEvent,
  ModelEntry,
  ModelRef,
  ModelState,
  Replayed,
  SlotView,
} from "./types.ts";
export { MARKET_CONSENSUS } from "./types.ts";

const fail = (e: LifecycleEvent, why: string): never => {
  throw new Error(`lifecycle ${e.kind} ${e.model ?? ""}@${e.version ?? ""} (${e.slot}): ${why}`);
};
const approved = (a: Approval | null) =>
  a !== null && a.by.trim() !== "" && a.statement.trim() !== "";
const same = (a: ModelRef | null, m: ModelEntry) =>
  a !== null && a.model === m.model && a.version === m.version;

/** @returns every model's state and every slot's view; throws on the first invalid event */
export function replay(events: readonly LifecycleEvent[]): Replayed {
  const models: ModelEntry[] = [];
  const slots = new Map<string, SlotView>();
  for (const e of events) {
    const slot = slots.get(e.slot) ?? {
      slot: e.slot,
      production: null,
      previous: null,
      killed: false,
    };
    slots.set(e.slot, slot);
    if (!e.actor.trim() || !e.reason.trim()) fail(e, "actor and reason are required");
    const find = () =>
      models.find((m) => m.slot === e.slot && m.model === e.model && m.version === e.version);
    const entry = () => {
      const m = find();
      if (!m) return fail(e, "not registered");
      if (m.state === "retired") fail(e, "the model is retired");
      return m;
    };
    const move = (m: ModelEntry, s: ModelState) => Object.assign(m, { state: s, since: e.at });
    const prodEntry = () => models.find((m) => m.slot === e.slot && same(slot.production, m));
    switch (e.kind) {
      case "register":
        if (!e.model || !e.version) fail(e, "model and version are required");
        if (find()) fail(e, "already registered");
        models.push({
          slot: e.slot,
          model: e.model as string,
          version: e.version as string,
          state: "development",
          frozenHash: null,
          since: e.at,
        });
        break;
      case "enter-shadow": {
        const m = entry();
        if (m.state !== "development") fail(e, "only a development model can enter shadow");
        if (!e.frozenHash) fail(e, "a frozen hash is required to enter shadow");
        Object.assign(move(m, "shadow"), { frozenHash: e.frozenHash });
        break;
      }
      case "promote": {
        const m = entry();
        if (m.state !== "shadow") fail(e, "only a shadow model can be promoted");
        if (!approved(e.approval)) fail(e, "a recorded owner approval is required");
        if (!e.evidence) fail(e, "an evidence report is required");
        const old = prodEntry();
        if (old) move(old, "shadow");
        slot.previous = slot.production;
        slot.production = { model: m.model, version: m.version };
        move(m, "production");
        break;
      }
      case "rollback": {
        const cur = prodEntry();
        if (!cur) fail(e, "the slot has no production model to roll back");
        const prev = models.find((m) => m.slot === e.slot && same(slot.previous, m));
        if (!prev || prev.state !== "shadow")
          fail(e, "no previous production model in shadow to restore");
        move(cur as ModelEntry, "shadow");
        move(prev as ModelEntry, "production");
        slot.previous = slot.production;
        slot.production = {
          model: (prev as ModelEntry).model,
          version: (prev as ModelEntry).version,
        };
        break;
      }
      case "kill":
        if (slot.killed) fail(e, "the kill switch is already on");
        slot.killed = true;
        break;
      case "restore":
        if (!slot.killed) fail(e, "the kill switch is not on");
        if (!approved(e.approval)) fail(e, "restoring needs a recorded owner approval");
        slot.killed = false;
        break;
      case "demote": {
        const cur = prodEntry();
        if (!cur) fail(e, "the slot has no production model to demote");
        if (!e.evidence) fail(e, "an evidence report is required");
        move(cur as ModelEntry, "shadow");
        slot.production = null;
        break;
      }
      case "retire": {
        const m = entry();
        if (m.state === "production")
          fail(e, "a production model cannot be retired; demote or roll back first");
        move(m, "retired");
        break;
      }
    }
  }
  return { models, slots };
}

/** What the slot serves: its production model, or market consensus (none, or killed). */
export function servingOf(r: Replayed, slot: string): ModelRef | typeof MARKET_CONSENSUS {
  const s = r.slots.get(slot);
  return !s || s.killed || !s.production ? MARKET_CONSENSUS : s.production;
}

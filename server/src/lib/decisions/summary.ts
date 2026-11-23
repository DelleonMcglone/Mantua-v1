/**
 * Task 033 — one line for the timeline from a step's result: the module's
 * own fields put into words (the call, the thesis version, the preview's
 * size and maximum loss), never a number of the flow's own.
 */

import type { Runnable } from "./steps.ts";

type O = Record<string, unknown>;
const obj = (v: unknown): O => (v && typeof v === "object" ? (v as O) : {});
const s = (v: unknown): string =>
  v === null || v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v);
const count = (v: unknown): string => (Array.isArray(v) ? String(v.length) : "0");

/**
 * @param kind the step
 * @param result its result, as the module returned it
 */
export function summaryOf(kind: Runnable, result: unknown): string {
  const r = obj(result);
  if ("error" in r) return `could not run: ${s(r["error"])}`;
  switch (kind) {
    case "findings":
      return `${count(r["findings"])} findings read`;
    case "comparison":
      return r["consensus"]
        ? `market consensus ${s(obj(r["consensus"])["homeProb"])} (home)`
        : "comparison read; no market consensus stored";
    case "call":
      return `Mantua's call: ${s(r["call"])}`;
    case "thesis":
      return r["note"] ? s(r["note"]) : `thesis version ${s(r["version"])}, call ${s(r["call"])}`;
    case "scenarios":
      return `${count(r["rows"])} scenarios run`;
    case "size":
      return `recommended size ${s(r["contracts"])} contracts (${s(r["reason"])})`;
    case "preview":
      return `preview ${s(r["id"])}: ${s(obj(r["confirm"])["size"])} contracts, maximum loss $${s(obj(r["confirm"])["maxLossUsd"])}, call ${s(r["call"])}`;
  }
}

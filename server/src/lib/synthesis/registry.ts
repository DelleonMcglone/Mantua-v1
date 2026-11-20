/**
 * Task 008 — the synthesis version registry and weight history. A version
 * id is a hash of everything that determines its output (method, λ,
 * weights, bootstrap samples, gate, training window, seed), so the same
 * fit always gets the same id and any change gets a new one. Versions are
 * kept in registration order; `production` names the version in use per
 * decision time. A refit is compared with the previous version of the same
 * decision time, and large swings or sign flips are flagged. Pure.
 */

import { createHash } from "node:crypto";
import type { SynthesisVersion, Weights } from "./types.ts";

export const REGISTRY_SCHEMA = "synthesis-registry/1";
/** A weight change at least this large is flagged. */
export const SWING_THRESHOLD = 0.25;

export interface Registry {
  schema: string;
  versions: SynthesisVersion[];
  /** decision label → production version id. */
  production: Record<string, string>;
}

export interface Swing {
  model: string;
  from: number;
  to: number;
  kind: "sign flip" | "large change";
}

/** JSON with sorted keys, so equal objects hash equally. */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(",")}]`;
  if (x && typeof x === "object")
    return `{${Object.keys(x)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((x as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(x);
}

/** @returns "syn-" + the first 12 hex digits of the sha256 of the version's content */
export function versionId(v: Omit<SynthesisVersion, "id">): string {
  return `syn-${createHash("sha256").update(canonical(v)).digest("hex").slice(0, 12)}`;
}

export const emptyRegistry = (): Registry => ({
  schema: REGISTRY_SCHEMA,
  versions: [],
  production: {},
});

/** @returns sign flips and changes of at least `threshold`, model by model */
export function weightSwings(prev: Weights, next: Weights, threshold = SWING_THRESHOLD): Swing[] {
  const models = [...new Set([...Object.keys(prev.w), ...Object.keys(next.w)])].sort();
  const out: Swing[] = [];
  for (const model of models) {
    const from = prev.w[model] ?? 0;
    const to = next.w[model] ?? 0;
    if (from * to < 0) out.push({ model, from, to, kind: "sign flip" });
    else if (Math.abs(to - from) >= threshold) out.push({ model, from, to, kind: "large change" });
  }
  return out;
}

/**
 * @param production true to make it the production version of its decision time
 * @returns the new registry, the stored version and the swings against the previous version
 */
export function register(
  reg: Registry,
  v: Omit<SynthesisVersion, "id">,
  production: boolean,
): { registry: Registry; version: SynthesisVersion; swings: Swing[] } {
  const id = versionId(v);
  const existing = reg.versions.find((x) => x.id === id);
  const prev = [...reg.versions].reverse().find((x) => x.decision === v.decision);
  const version = existing ?? { id, ...v };
  const swings = existing || !prev ? [] : weightSwings(prev.weights, v.weights);
  return {
    registry: {
      ...reg,
      versions: existing ? reg.versions : [...reg.versions, version],
      production: production ? { ...reg.production, [v.decision]: id } : reg.production,
    },
    version,
    swings,
  };
}

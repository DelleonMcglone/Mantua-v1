/**
 * Task 013 — building and reading spec fields. `known` needs a source;
 * `unknown` needs a reason. `fieldAt` reads a field by its dotted path,
 * which completeness, diffs and summaries share.
 */

import type { ContractSpec, Field, FieldSource } from "./model.ts";

/**
 * A known field.
 * @param value the value
 * @param source where it came from
 * @param note optional detail (the sentence or API field it came from)
 */
export const known = <T>(value: T, source: FieldSource, note: string | null = null): Field<T> => ({
  status: "known",
  value,
  source,
  note,
});

/**
 * An unknown field.
 * @param note why it is unknown
 */
export const unknown = <T>(note: string): Field<T> => ({
  status: "unknown",
  value: null,
  source: null,
  note,
});

/**
 * A field by dotted path ("edge.tie").
 * @param spec the spec
 * @param path section.field
 * @returns the field, or null for a path that does not exist
 */
export function fieldAt(spec: ContractSpec, path: string): Field<unknown> | null {
  const [section, name] = path.split(".");
  if (!section || !name || !(section in spec) || section === "identity" || section === "provenance")
    return null;
  const s = spec[section as "event" | "edge" | "settlement" | "trading"] as Record<
    string,
    Field<unknown> | undefined
  >;
  return s[name] ?? null;
}

/**
 * Every field path of a spec, in a stable order.
 * @param spec the spec
 */
export function fieldPaths(spec: ContractSpec): string[] {
  return (["event", "edge", "settlement", "trading"] as const).flatMap((s) =>
    Object.keys(spec[s]).map((k) => `${s}.${k}`),
  );
}

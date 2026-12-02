/**
 * Task 010 — frozen versions in shadow: a registry entry is one model and
 * one frozen version (registry version + code hash, Task 007's
 * `frozenVersion`), and only forecasts recorded under exactly that version
 * count toward its shadow record. A code or parameter change gives a new
 * recorded version, which starts a new record. Pure.
 */

import type { ModelRef } from "./types.ts";

export const versionMatches = (
  entry: ModelRef,
  recorded: { model: string; modelVersion: string },
): boolean => entry.model === recorded.model && entry.version === recorded.modelVersion;

/** @returns recorded versions of a registered model that are not registered (a code change). */
export function unregisteredVersions(
  model: string,
  registered: readonly ModelRef[],
  recorded: readonly { model: string; modelVersion: string }[],
): string[] {
  const known = new Set(registered.filter((r) => r.model === model).map((r) => r.version));
  return [
    ...new Set(
      recorded
        .filter((r) => r.model === model && !known.has(r.modelVersion))
        .map((r) => r.modelVersion),
    ),
  ];
}

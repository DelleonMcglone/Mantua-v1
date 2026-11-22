/**
 * Task 019 — the owner's saved "what if" scenarios, versioned. Saving a
 * name again with different overrides adds the next version; saving the
 * same overrides again adds nothing. Only definitions are stored here:
 * scenario results are hypothetical and are never written anywhere.
 */

import { and, desc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { savedScenarios } from "../../db/schema/saved-scenarios.ts";
import type { Scenario } from "./engine.ts";
import { FIELDS, type Overrides } from "./schema.ts";

/** JSON with keys sorted: a definition read back from jsonb must compare equal to the one saved. */
const stable = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );

/**
 * @param db the Drizzle client
 * @param name the scenario's name
 * @param version a version, or the latest when omitted
 * @returns the scenario, or null when no such name or version exists
 */
export async function loadScenario(
  db: DB,
  name: string,
  version?: number,
): Promise<Scenario | null> {
  const t = savedScenarios;
  const where =
    version === undefined ? eq(t.name, name) : and(eq(t.name, name), eq(t.version, version));
  const row = (await db.select().from(t).where(where).orderBy(desc(t.version)).limit(1)).at(0);
  return row ? { id: row.name, version: row.version, overrides: row.overrides as Overrides } : null;
}

/**
 * @param db the Drizzle client
 * @param name the scenario's name (letters, digits, dashes; at most 64)
 * @param overrides the overrides; only known fields are accepted
 * @returns the scenario as saved, with its version
 * @throws when the name is malformed or a field is unknown
 */
export async function saveScenario(db: DB, name: string, overrides: Overrides): Promise<Scenario> {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name))
    throw new Error(
      "a scenario name is lower-case letters, digits and dashes, at most 64 characters",
    );
  const unknown = Object.keys(overrides).filter((k) => !(FIELDS as readonly string[]).includes(k));
  if (unknown.length > 0) throw new Error(`unknown field: ${unknown.join(", ")}`);
  const latest = await loadScenario(db, name);
  if (latest && stable(latest.overrides) === stable(overrides)) return latest;
  const version = (latest?.version ?? 0) + 1;
  await db.insert(savedScenarios).values({ name, version, overrides }).onConflictDoNothing();
  return { id: name, version, overrides };
}

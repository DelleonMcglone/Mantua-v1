/**
 * Task 030 — deduplication and versions. A finding's key is one source's
 * line on one subject: source, type, the linked players (or teams) and
 * games. Drafts with the same key and status merge into one finding with
 * all their records, so the same story told several times is one finding.
 * A new status, a new claim or new records on a key make a new version
 * linked to the first; a retraction makes a retracted version. Nothing
 * earlier is ever changed.
 */

import { createHash } from "node:crypto";
import type { Draft } from "./validate.ts";
import type { Finding, FindingSource } from "./types.ts";

/** Findings before the Mantua and market checks are added. */
export type Versioned = Omit<Finding, "inMantua" | "priced">;

/** @returns the stable key of the line a draft belongs to */
export function keyOf(d: Pick<Draft, "sourceId" | "type" | "entities">): string {
  const subject = d.entities.playerIds.length > 0 ? d.entities.playerIds : d.entities.teamKeys;
  const raw = [d.sourceId, d.type, subject.join(","), d.entities.gameIds.join(",")].join("|");
  return `F-${createHash("sha256").update(raw).digest("hex").slice(0, 16)}`;
}

const mergeSources = (a: FindingSource[], b: FindingSource[]): FindingSource[] => {
  const seen = new Set(a.map((s) => s.recordId));
  return [...a, ...b.filter((s) => !seen.has(s.recordId))].sort(
    (x, y) => x.publishedMs - y.publishedMs,
  );
};

function fromDraft(d: Draft, key: string, version: number): Versioned {
  return {
    key,
    version,
    status: "active",
    claim: d.claim,
    type: d.type,
    entities: d.entities,
    publishedMs: d.publishedMs,
    retrievedMs: d.retrievedMs,
    sources: d.sources,
    statusClass: d.statusClass,
  };
}

/**
 * @param drafts this run's validated drafts
 * @returns the drafts with the same key, status and retraction merged into one, sources combined
 */
export function dedupe(drafts: readonly Draft[]): Draft[] {
  const groups = new Map<string, Draft>();
  for (const d of [...drafts].sort((a, b) => a.publishedMs - b.publishedMs)) {
    const g = `${keyOf(d)}|${d.statusClass ?? ""}|${d.retracts ?? ""}`;
    const prev = groups.get(g);
    groups.set(
      g,
      prev
        ? {
            ...prev,
            sources: mergeSources(prev.sources, d.sources),
            retrievedMs: Math.max(prev.retrievedMs, d.retrievedMs),
          }
        : d,
    );
  }
  return [...groups.values()];
}

/**
 * @param drafts this run's validated drafts
 * @param latest the latest stored version of each key
 * @returns the new versions to store, oldest first; drafts that add nothing produce none
 */
export function assignVersions(
  drafts: readonly Draft[],
  latest: ReadonlyMap<string, Versioned>,
): Versioned[] {
  const out: Versioned[] = [];
  const current = new Map(latest);
  for (const d of dedupe(drafts).sort((a, b) => a.publishedMs - b.publishedMs)) {
    const key = d.retracts ?? keyOf(d);
    const prev = current.get(key);
    let next: Versioned;
    if (d.retracts) {
      if (!prev || prev.status === "retracted") continue;
      next = {
        ...prev,
        version: prev.version + 1,
        status: "retracted",
        sources: mergeSources(prev.sources, d.sources),
        retrievedMs: d.retrievedMs,
      };
    } else if (!prev) next = fromDraft(d, key, 1);
    else if (prev.status === "active" && prev.statusClass === d.statusClass) {
      const sources = mergeSources(prev.sources, d.sources);
      if (sources.length === prev.sources.length) continue;
      next = { ...prev, version: prev.version + 1, sources, retrievedMs: d.retrievedMs };
    } else next = { ...fromDraft(d, key, prev.version + 1) };
    current.set(key, next);
    out.push(next);
  }
  return out;
}

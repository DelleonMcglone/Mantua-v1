/**
 * Task 031 — news events from Task 030 research findings: each finding
 * version recorded in the run's window, at or above the settings'
 * importance, becomes a news signal (injury or status, lineup). Retracted
 * versions are signals too: a retraction is news. Pure.
 */

import type { Stored } from "../research/store-read.ts";
import type { MonitorSettings } from "./settings.ts";
import type { EventType, Signal } from "./types.ts";

const RANK = { low: 0, medium: 1, high: 2 } as const;
const TYPE: Partial<Record<Stored["type"], EventType>> = {
  injury_status: "injury_status",
  suspension: "injury_status",
  lineup: "lineup",
};

/**
 * @param versions finding versions recorded in (sinceMs, untilMs]
 * @param s the monitor settings
 * @param positions each linked player's position, by GSIS id
 * @param detectedMs when the monitor saw them
 */
export function newsSignals(
  versions: readonly Stored[],
  s: MonitorSettings,
  positions: ReadonlyMap<string, string>,
  detectedMs: number,
): Signal[] {
  return versions.flatMap((f) => {
    const type = TYPE[f.type];
    if (!type || RANK[f.importance] < RANK[s.newsMinImportance]) return [];
    const first = f.sources.at(0);
    const player = f.entities.playerIds.at(0);
    return [
      {
        stream: "news" as const,
        type,
        source: {
          kind: "research_finding",
          id: `${f.key}@${String(f.version)}`,
          tier: first?.tier ?? null,
          url: first?.url ?? null,
        },
        entities: { ...f.entities, contractIds: [] },
        statusClass: f.status === "retracted" ? null : f.statusClass,
        position: player ? (positions.get(player) ?? null) : null,
        eventMs: f.publishedMs,
        publishedMs: f.publishedMs,
        detectedMs,
        magnitude: null,
        measure: null,
        venue: null,
        detail: f.status === "retracted" ? `retracted: ${f.claim}` : f.claim,
      },
    ];
  });
}

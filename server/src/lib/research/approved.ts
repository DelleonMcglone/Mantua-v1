/**
 * Task 030 — the approved source list, the only sources research agents
 * may read (owner approval 2026-11-23, docs/sources/research-sources.md).
 * Each source names its hosts; a fetch to any other host is refused, so
 * there is no open-web search or scraping. Adding a source is an owner
 * decision and a new list version.
 */

import type { Tier } from "./types.ts";

export interface ApprovedSource {
  id: string;
  outlet: string;
  tier: Tier;
  /** Feeds the readers implement. */
  feeds: readonly string[];
  /** URL prefixes a fetch may start with. */
  prefixes: readonly string[];
  terms: string;
}

export const SOURCES_VERSION = 1;

export const APPROVED: readonly ApprovedSource[] = [
  {
    id: "sportradar_nfl",
    outlet: "Sportradar (NFL official data)",
    tier: "official",
    feeds: ["weekly_injuries", "daily_transactions"],
    prefixes: ["https://api.sportradar.com/nfl/official/"],
    terms: "Licensed data (D-102); stored as structured fields with a short excerpt.",
  },
  {
    id: "nflverse_injuries",
    outlet: "NFL injury report (nflverse mirror)",
    tier: "official",
    feeds: ["injury_reports", "weekly_rosters"],
    prefixes: ["https://github.com/nflverse/nflverse-data/releases/download/"],
    terms: "Open data, already used by Task 004.",
  },
  {
    id: "espn_site",
    outlet: "ESPN",
    tier: "established",
    feeds: ["news", "injuries"],
    prefixes: ["https://site.api.espn.com/apis/site/v2/sports/football/nfl/"],
    terms:
      "Owner-approved for production use 2026-11-23; no contract. Headlines and short excerpts with a link only.",
  },
];

/**
 * @param id a source id
 * @returns the approved source, or null when the id is not on the list
 */
export function approvedSource(id: string): ApprovedSource | null {
  return APPROVED.find((s) => s.id === id) ?? null;
}

/**
 * @param url a URL about to be fetched
 * @returns the approved source it belongs to
 * @throws when the URL belongs to no approved source
 */
export function assertApprovedUrl(url: string): ApprovedSource {
  const hit = APPROVED.find((s) => s.prefixes.some((p) => url.startsWith(p)));
  if (!hit) throw new Error(`not an approved research source: ${url}`);
  return hit;
}

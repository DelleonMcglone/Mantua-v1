/**
 * A team's current roster from ESPN's team page (owner's report,
 * 2026-12-07: a player named in an injury report or as a starter must be
 * on that team's roster). ESPN is an approved source
 * (docs/sources/research-sources.md). The stored roster is refreshed a few
 * teams at a time, so it can lag a trade or a release by days; this read
 * is the current one. It is used only to check names (game-snapshot.ts)
 * and never reaches the estimator.
 */
import { ESPN_SITE_ORIGIN } from "./espn-depth.ts";

type FetchImpl = typeof fetch;

const TIMEOUT_MS = 3000;
const TTL_MS = 30 * 60_000;
/** A failed read is remembered this long, so a slate of sixteen games does
 *  not wait on thirty-two timeouts while the page is down. */
const FAILED_TTL_MS = 2 * 60_000;

/** Canonical codes whose ESPN abbreviation differs. */
const ESPN_ABBREVIATION: Readonly<Record<string, string>> = { JAC: "jax", WAS: "wsh", LA: "lar" };

const rec = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * @param code canonical team code (LV, JAC, LA…)
 * @returns the roster URL, or null for anything that is not a team code
 */
export function rosterUrl(code: string): string | null {
  if (!/^[A-Z]{2,3}$/.test(code)) return null;
  const abbreviation = ESPN_ABBREVIATION[code] ?? code.toLowerCase();
  return `${ESPN_SITE_ORIGIN}/apis/site/v2/sports/football/nfl/teams/${abbreviation}/roster`;
}

/**
 * @param payload the body of a roster response
 * @returns every player's name, in every group the page lists (offense,
 *   defense, special teams, injured reserve, practice squad, suspended)
 */
export function parseRosterNames(payload: unknown): string[] {
  const groups = rec(payload)?.["athletes"];
  if (!Array.isArray(groups)) return [];
  const names: string[] = [];
  for (const group of groups) {
    const items = rec(group)?.["items"];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const athlete = rec(item);
      const name = athlete?.["displayName"] ?? athlete?.["fullName"];
      if (typeof name === "string" && name.trim() !== "") names.push(name.trim().slice(0, 80));
    }
  }
  return names;
}

/**
 * @param code canonical team code
 * @returns the roster's names, or null when the page listed none
 */
export async function fetchRosterNames(
  code: string,
  fetchImpl: FetchImpl = fetch,
): Promise<string[] | null> {
  const url = rosterUrl(code);
  if (url === null) return null;
  const res = await fetchImpl(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`roster answered ${String(res.status)}`);
  const names = parseRosterNames(await res.json());
  return names.length > 0 ? names : null;
}

/**
 * A reader with a 30 minute cache per team. A failed read answers null (the
 * stored roster is checked instead) and is tried again two minutes later.
 */
export function productionRosters(
  fetchImpl: FetchImpl = fetch,
): (code: string) => Promise<string[] | null> {
  const store = new Map<string, { until: number; value: Promise<string[] | null> }>();
  return (code) => {
    const hit = store.get(code);
    if (hit && Date.now() < hit.until) return hit.value;
    const entry = { until: Date.now() + TTL_MS, value: Promise.resolve<string[] | null>(null) };
    entry.value = fetchRosterNames(code, fetchImpl).catch(() => {
      entry.until = Date.now() + FAILED_TTL_MS;
      return null;
    });
    store.set(code, entry);
    return entry.value;
  };
}

/** One cache for the process. */
export const readProductionRoster = productionRosters();

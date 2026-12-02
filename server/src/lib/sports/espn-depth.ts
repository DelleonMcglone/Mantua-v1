/**
 * The quarterback order from ESPN's team depth chart (owner, 2026-11-29:
 * "QB status, be it the starter or backup, should always be known").
 * ESPN is an approved source (docs/sources/research-sources.md). The read
 * is context for the brief only; the estimator keeps its own starter rule
 * (roster-rules.ts).
 */

type FetchImpl = typeof fetch;

export const ESPN_SITE_ORIGIN = "https://site.api.espn.com";
const TIMEOUT_MS = 3000;
const TTL_MS = 30 * 60_000;

/** Canonical codes whose ESPN abbreviation differs. */
const ESPN_ABBREVIATION: Readonly<Record<string, string>> = { JAC: "jax", WAS: "wsh", LA: "lar" };

const rec = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * @param code canonical team code (LV, JAC, LA…)
 * @returns the depth chart URL, or null for anything that is not a team code
 */
export function depthChartUrl(code: string): string | null {
  if (!/^[A-Z]{2,3}$/.test(code)) return null;
  const abbreviation = ESPN_ABBREVIATION[code] ?? code.toLowerCase();
  return `${ESPN_SITE_ORIGIN}/apis/site/v2/sports/football/nfl/teams/${abbreviation}/depthcharts`;
}

/**
 * @param payload the body of a depth chart response
 * @returns quarterbacks in depth order, first is the starter; empty when the chart has none
 */
export function parseDepthQuarterbacks(payload: unknown): string[] {
  const charts = rec(payload)?.["depthchart"];
  if (!Array.isArray(charts)) return [];
  for (const chart of charts) {
    const athletes = rec(rec(rec(chart)?.["positions"])?.["qb"])?.["athletes"];
    if (!Array.isArray(athletes)) continue;
    const names = athletes
      .map((a) => rec(a)?.["displayName"])
      .filter((n): n is string => typeof n === "string" && n.trim() !== "")
      .map((n) => n.trim().slice(0, 80));
    if (names.length > 0) return names;
  }
  return [];
}

/**
 * @param code canonical team code
 * @returns quarterbacks in depth order, or null when the chart could not be read
 */
export async function fetchDepthQuarterbacks(
  code: string,
  fetchImpl: FetchImpl = fetch,
): Promise<string[] | null> {
  const url = depthChartUrl(code);
  if (url === null) return null;
  const res = await fetchImpl(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`depth chart answered ${String(res.status)}`);
  const names = parseDepthQuarterbacks(await res.json());
  return names.length > 0 ? names : null;
}

/**
 * A reader with a 30 minute cache per team. A failed read is forgotten, so
 * the next view tries again.
 */
export function productionDepthCharts(
  fetchImpl: FetchImpl = fetch,
): (code: string) => Promise<string[] | null> {
  const store = new Map<string, { at: number; value: Promise<string[] | null> }>();
  return (code) => {
    const hit = store.get(code);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    const value = fetchDepthQuarterbacks(code, fetchImpl);
    store.set(code, { at: Date.now(), value });
    value.catch(() => store.delete(code));
    return value;
  };
}

/** One cache for the process. */
export const readProductionDepthChart = productionDepthCharts();

/**
 * Task 001 (D-152) — what the odds commands share: argument parsing, the
 * season range and the schedule fetch. Nothing here reads the environment,
 * so the free baseline runs without one; the provider lives in
 * `odds-provider.ts`.
 */

import { NFLVERSE_GAMES_URL } from "../lib/forecast/nflverse.ts";
import { parseCanonicalGames, type CanonicalGame } from "../lib/odds/schedule.ts";
import { requireSeasons, type VaultAccess } from "../lib/vault/seasons.ts";

/** `key=value` argument, or the default. */
export const arg = (k: string, d: string): string =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

/** "2020-2025" or "2023" → [2020, …, 2025]. */
export function seasonRange(s: string): number[] {
  const [a, b] = s.split("-").map(Number) as [number, number | undefined];
  const end = b ?? a;
  if (!Number.isFinite(a) || !Number.isFinite(end) || end < a) throw new Error(`bad seasons: ${s}`);
  return Array.from({ length: end - a + 1 }, (_, i) => a + i);
}

/** The schedule for these seasons from nflverse's public file. */
export async function fetchSchedule(
  seasons: readonly number[],
  access?: VaultAccess,
): Promise<CanonicalGame[]> {
  requireSeasons(seasons, access);
  const res = await fetch(NFLVERSE_GAMES_URL, { redirect: "follow" });
  if (!res.ok) throw new Error(`nflverse ${String(res.status)}`);
  return parseCanonicalGames(await res.text(), new Set(seasons), access);
}

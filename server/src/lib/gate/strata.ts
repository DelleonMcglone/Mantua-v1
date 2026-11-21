/**
 * Task 011 — strata for the extended look-ahead sample (review finding 3).
 * A game is a "qb change" when either team's recorded starter differs from
 * that team's previous game's, a "short week" when either team has 4 or
 * fewer days' rest, otherwise "other". Draws are seeded, with replacement,
 * and balanced by stratum. Pure.
 */

interface Game {
  gameId: string;
  home: string;
  away: string;
  kickoffMs: number;
}

interface Extra {
  homeQb: string | null;
  awayQb: string | null;
  homeRest: number | null;
  awayRest: number | null;
}

export type Stratum = "qb change" | "short week" | "other";

export function strataOf(
  games: readonly Game[],
  extras: ReadonlyMap<string, Extra>,
): Map<string, Stratum> {
  const lastQb = new Map<string, string | null>();
  const out = new Map<string, Stratum>();
  for (const g of [...games].sort((a, b) => a.kickoffMs - b.kickoffMs)) {
    const x = extras.get(g.gameId);
    const changed = (team: string, qb: string | null | undefined) =>
      lastQb.has(team) && qb != null && lastQb.get(team) != null && lastQb.get(team) !== qb;
    const short = [x?.homeRest, x?.awayRest].some((r) => r != null && r <= 4);
    out.set(
      g.gameId,
      changed(g.home, x?.homeQb) || changed(g.away, x?.awayQb)
        ? "qb change"
        : short
          ? "short week"
          : "other",
    );
    lastQb.set(g.home, x?.homeQb ?? null);
    lastQb.set(g.away, x?.awayQb ?? null);
  }
  return out;
}

export function drawStratified(
  strata: ReadonlyMap<string, string>,
  perStratum: number,
  rnd: () => number,
): string[] {
  const by = new Map<string, string[]>();
  for (const [id, s] of strata) by.set(s, [...(by.get(s) ?? []), id]);
  return [...by.keys()].sort().flatMap((s) => {
    const ids = by.get(s) ?? [];
    return Array.from({ length: perStratum }, () => ids[Math.floor(rnd() * ids.length)]);
  });
}

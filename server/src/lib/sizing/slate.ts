/**
 * Task 018 — sizing a slate: every opportunity sized together.
 *
 *  1. Same game = one exposure. Each opportunity pays on one team
 *     (`teamKey`: YES on a team and NO on its opponent are the same
 *     exposure). Within a game the best one by conservative net EV per
 *     dollar is kept. A contract paying on the other team would offset it
 *     and is left out; one paying on the same team (another venue) would
 *     double it and is left out. A position already held decides the
 *     side: a new one on the other team is left out as offsetting.
 *  2. Each kept opportunity is sized on its own (`sizeOne`).
 *  3. If the stakes together exceed the slate limit — the least of the
 *     total Kelly budget, the day, week and NFL-exposure room, and
 *     available capital — every stake is scaled down by the same factor.
 *     One that falls under its minimum order, or whose net EV is no longer
 *     positive, is left out.
 * Results are ranked by conservative net EV per dollar. Different games
 * are treated as independent here. Pure; no order is placed.
 */

import type { FitFor } from "./exposure-fit.ts";
import type { PortfolioState } from "./portfolio.ts";
import type { SettingsVersion } from "./settings.ts";
import { sizeOne } from "./size.ts";
import { NOTE, type Opportunity, type SizeResult } from "./types.ts";

const DAY = 86_400_000;
const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
export const INDEPENDENCE_FLAG =
  "Different games are treated as independent. Correlated exposure (several bets resting on the same model factor) is handled in the later portfolio exposure task.";

/**
 * @param opps the slate's opportunities, all at one as_of
 * @param pf the portfolio at as_of
 * @param v the settings version in force at as_of
 * @param flatStakeUsd the backtest's flat-stake rule, or none
 */
export function sizeSlate(
  opps: readonly Opportunity[],
  pf: PortfolioState,
  v: SettingsVersion,
  flatStakeUsd?: number,
  fitFor?: FitFor,
) {
  const leftOut: { contractId: string; side: string; gameId: string; reason: string }[] = [];
  const out = (o: Opportunity, reason: string) =>
    leftOut.push({ contractId: o.contractId, side: o.side, gameId: o.gameId, reason });
  const kept: { o: Opportunity; r: SizeResult }[] = [];
  for (const gameId of [...new Set(opps.map((o) => o.gameId))]) {
    const held = pf.positions().find((p) => p.gameId === gameId);
    const sized = opps
      .filter((o) => o.gameId === gameId)
      .map((o) => ({ o, r: sizeOne(o, pf, v, flatStakeUsd, fitFor?.(o, pf)) }))
      .sort((a, b) => b.r.rankKey - a.r.rankKey);
    let chosen: Opportunity | null = null;
    for (const x of sized) {
      if (held && held.teamKey !== x.o.teamKey)
        out(x.o, `would offset the position already held on ${held.teamKey} in this game`);
      else if (x.r.contracts === 0) out(x.o, x.r.reason ?? "size zero");
      else if (chosen === null) {
        chosen = x.o;
        kept.push(x);
      } else if (chosen.teamKey !== x.o.teamKey)
        out(x.o, `same game: would offset the recommended position on ${chosen.teamKey}`);
      else
        out(
          x.o,
          `same game and outcome as ${chosen.contractId.slice(0, 12)} on ${chosen.venue}: one exposure, the better one is used`,
        );
    }
  }
  const s = v.settings;
  const capital = pf.capitalUsd();
  const asOf = opps.at(0)?.asOf ?? 0;
  const limits = [
    { name: "total Kelly budget", usd: s.totalKellyBudget * capital },
    {
      name: "maximum per day",
      usd: s.maxPctPerDay * capital - pf.committedSince(Math.floor(asOf / DAY) * DAY),
    },
    {
      name: "maximum per week",
      usd: s.maxPctPerWeek * capital - pf.committedSince(asOf - 7 * DAY),
    },
    { name: "maximum NFL exposure", usd: s.maxPctNflExposure * capital - pf.exposureUsd() },
    { name: "available capital", usd: pf.availableUsd() },
  ].map((l) => ({ ...l, usd: Math.max(l.usd, 0) }));
  const limit = [...limits].sort((a, b) => a.usd - b.usd).at(0) ?? { name: "none", usd: Infinity };
  const total = kept.reduce((a, x) => a + x.r.dollars, 0);
  const scale = total > limit.usd && total > 0 ? limit.usd / total : 1;
  const results: SizeResult[] = [];
  for (const { o, r } of kept.sort((a, b) => b.r.rankKey - a.r.rankKey)) {
    if (scale === 1) {
      results.push(r);
      continue;
    }
    const n = Math.floor(r.contracts * scale + 1e-9);
    const q = n >= o.minOrder ? o.at(n) : null;
    if (!q || q.label !== "positive" || q.netEv <= 0) {
      out(
        o,
        `scaled by ${String(r4(scale))} to fit the slate's ${limit.name}: ${String(n)} contracts is under the minimum order or no longer positive`,
      );
      continue;
    }
    const dollars = r2(n * q.price);
    results.push({
      ...r,
      contracts: n,
      dollars,
      pctOfCapital: r4(dollars / capital),
      bindingLimit: `scaled by ${String(r4(scale))} to fit the slate's ${limit.name} (was ${String(r.contracts)} contracts: ${r.bindingLimit})`,
      risk: r.risk
        ? {
            ...r.risk,
            netEvPerContract: q.netEv,
            netEvInterval: [q.low, q.high],
            netEvUsd: r2(q.netEv * n),
            maxLossUsd: dollars,
          }
        : null,
      rankKey: r4(q.low / q.price),
    });
  }
  const dollars = r2(results.reduce((a, x) => a + x.dollars, 0));
  return {
    asOf,
    settingsVersion: v.version,
    sized: results,
    leftOut,
    totals: {
      dollars,
      pctOfCapital: capital > 0 ? r4(dollars / capital) : 0,
      limit: limit.name,
      limitUsd: r2(limit.usd),
      scale: r4(scale),
      limits,
    },
    flags: [INDEPENDENCE_FLAG],
    note: NOTE,
  };
}

/**
 * Task 011 — the vault's other pre-registered views in the Stage 1 report
 * (review finding 11): the economic check (evaluation plan §7,
 * illustrative only) and the playoff games described separately. Excluded
 * inputs show direction only. Pure.
 */

import { excludedBy, type Exclusion } from "./exclusions.ts";
import { count, est, link, num, table, WITHHELD } from "./report-format.ts";
import type { Source } from "./report-types.ts";

export interface ExtraRun extends Source {
  lines: {
    model: string;
    mode: string;
    playoffs?: { n: number; paired: { logLoss: { mean: number; ci: [number, number] } } | null };
  }[];
  economic: {
    model: string;
    fee: number;
    r: { games: number; bets: number; roi: number; roiCi: [number, number]; hitRate: number };
  }[];
}

export function extraSection(run: ExtraRun, excl: readonly Exclusion[]): string {
  // plan §7: the economic check uses kickoff − 1 h forecasts
  const econ = run.economic.map((e, i) => {
    const w = (s: string) => (excludedBy(excl, e.model, "kickoff − 1 h") ? WITHHELD : s);
    return [
      e.model,
      `${num(e.fee * 100, 0)}%`,
      count(e.r.games),
      count(e.r.bets),
      w(est(e.r.roi, ...e.r.roiCi, 3)),
      w(num(e.r.hitRate, 3)),
      link(run, `economic[${String(i)}]`),
    ];
  });
  const play = run.lines.flatMap((l, i) => {
    const p = l.playoffs;
    if (!p) return [];
    const w = (s: string) => (excludedBy(excl, l.model, l.mode) ? WITHHELD : s);
    const d = p.paired?.logLoss;
    return [
      [
        l.model,
        l.mode,
        count(p.n),
        w(d ? est(d.mean, ...d.ci) : "—"),
        link(run, `lines[${String(i)}].playoffs`),
      ],
    ];
  });
  return [
    "## The vault's other pre-registered views",
    `### Economic check (illustrative only, evaluation plan §7)\n\nKickoff − 1 h forecasts, flat one-unit stakes at the closing moneyline with the vig, on the side whose expected profit after fees exceeds 3% of the stake, at each fee level. Every interval is reported; none decides a verdict (${link(run, "economic")}).`,
    table(["Model", "Fee", "Games", "Bets", "Return on stake [95%]", "Hit rate", "Source"], econ),
    `### Playoff games, described separately\n\nToo few to test (${link(run, "lines[*].playoffs")}).`,
    table(["Model", "Decision", "Games", "Model − market log loss [95%]", "Source"], play),
  ].join("\n\n");
}

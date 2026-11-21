/**
 * Task 011 — the Task 005 development information tests in the Stage 1
 * report (review finding 1): every model × decision time × market (the
 * close 2021–2025, the 2025 decision-time consensus). `devLeads` lists the
 * tests read as "adds information"; `devAgainst` lists those whose
 * coefficient beyond the market is wholly below zero. Excluded inputs show
 * direction only. Pure.
 */

import { excludedBy, MODE_OF, type Exclusion } from "./exclusions.ts";
import { count, est, link, table, WITHHELD } from "./report-format.ts";
import type { Source } from "./report-types.ts";

interface Interval {
  mean: number;
  lo: number;
  hi: number;
}
interface InfoTest {
  n: number;
  coefficient: Interval;
  deltaLogLoss: Interval;
  verdict: string;
}

export interface DevModels extends Source {
  modes: {
    mode: string;
    results: { name: string; info?: InfoTest; infoConsensus2025?: InfoTest }[];
  }[];
}

const MARKETS = [
  ["info", "closing line, 2021–2025"],
  ["infoConsensus2025", "decision-time consensus, 2025"],
] as const;

function tests(run: DevModels) {
  return run.modes.flatMap((m, i) =>
    m.results.flatMap((r, j) =>
      MARKETS.flatMap(([key, market]) => {
        const t = r[key];
        return t
          ? [
              {
                model: r.name,
                mode: MODE_OF[m.mode] ?? m.mode,
                market,
                t,
                ptr: `modes[${String(i)}].results[${String(j)}].${key}`,
              },
            ]
          : [];
      }),
    ),
  );
}

export const devTestCount = (run: DevModels) => tests(run).length;

function rows(run: DevModels, excl: readonly Exclusion[], keep: (t: InfoTest) => boolean) {
  return tests(run)
    .filter((x) => keep(x.t))
    .map((x) => {
      const w = (s: string) => (excludedBy(excl, x.model, x.mode) ? WITHHELD : s);
      const { coefficient: c, deltaLogLoss: d } = x.t;
      return [
        x.model,
        x.mode,
        x.market,
        count(x.t.n),
        w(est(c.mean, c.lo, c.hi, 3)),
        w(est(d.mean, d.lo, d.hi)),
        x.t.verdict,
        link(run, x.ptr),
      ];
    });
}

const HEAD = [
  "Model",
  "Decision",
  "Market",
  "Games",
  "Coefficient beyond market [95%]",
  "Model + market vs market, log loss [95%] (negative = model helps)",
  "Task 005 reading",
  "Source",
];

export function devLeads(run: DevModels, excl: readonly Exclusion[]): string {
  const r = rows(run, excl, (t) => t.verdict === "adds information");
  return [
    `**Development information tests (Task 005).** ${String(r.length)} of ${String(devTestCount(run))} tests read "adds information" (${link(run, "modes[*].results[*]")}). Task 005 called this a lead, not a finding: the tests are not corrected across the ${String(devTestCount(run))}, the 2025 decision-time market covers one season, the same model's test against the close finds no information, and efficiency is the model whose combination gain did not reproduce after the play-by-play re-release.`,
    table(HEAD, r),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function devAgainst(run: DevModels, excl: readonly Exclusion[]): string {
  const r = rows(run, excl, (t) => t.coefficient.hi < 0);
  return [
    `### Development tests where adding the model hurts\n\n${String(r.length)} of ${String(devTestCount(run))} Task 005 tests have a coefficient beyond the market wholly below zero (${link(run, "modes[*].results[*]")}).`,
    table(HEAD, r),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Task 011 — the Stage 1 evidence report, assembled: the headline (counts
 * computed from the runs, each linked), the evidence and context sections,
 * the limitations and the prepared (not made) gate decision. `unsourced`
 * must return nothing for the result. Pure.
 */

import type { Exclusion } from "./exclusions.ts";
import { link } from "./report-format.ts";
import type { ExplainCell, Source, VaultRun } from "./report-types.ts";

export interface Headline {
  vault: VaultRun;
  cells: readonly ExplainCell[];
  explain: Source;
  exclusions: readonly Exclusion[];
  eligibility: Source & { approvedModels: number; signals: number };
  prospective: Source & { lines: number; powered: number; maxScored: number };
  /** Distinct vault results among the lines (review finding 2). */
  distinct: number;
  /** Development tests read "adds information", of how many (review finding 1). */
  dev: Source & { leads: number; tests: number };
  /** Further sourced bullets (e.g. interim shadow records). */
  notes?: readonly string[];
}

const tally = <T>(xs: readonly T[], key: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return m;
};

export function headline(h: Headline): string {
  const v = tally(h.vault.lines, (l) => l.adjusted.verdict);
  const c = tally(h.vault.segmentMap, (s) => s.reading);
  const e = tally(h.cells, (x) => x.judgement);
  const n = (m: Map<string, number>, k: string) => String(m.get(k) ?? 0);
  const won = n(e, "model beat the market");
  return [
    "## Headline",
    `**No model signal is shown to beat the market.** On the vault (unseen 2006–2009 games), ${n(v, "market is more reliable")} of ${String(h.vault.lines.length)} lines have the verdict "market is more reliable" and ${n(v, "adds information beyond market")} "adds information beyond market" (${link(h.vault, "lines[*].adjusted.verdict")}). ${String(h.exclusions.length)} of those lines are excluded from the gate's claims for look-ahead; their direction stands a fortiori, their magnitudes are not quoted. The 28 lines are ${String(h.distinct)} distinct results, not 28 confirmations: the vault has no injury reports, snap counts or report-time QB data, so those specialists are silent there and repeat another model. The vault says little about whether injury or QB-report signals beat the market.`,
    `- **Development.** ${String(h.dev.leads)} of ${String(h.dev.tests)} Task 005 information tests read "adds information" (efficiency against the 2025 decision-time consensus, at both decision times); uncorrected, one season, and a lead rather than a finding (${link(h.dev, "modes[*].results[*]")}).`,
    `- **Segments.** ${n(c, "market more reliable")} of ${String(h.vault.segmentMap.length)} segment cells read "market more reliable", ${n(c, "model adds")} "model adds", ${n(c, "too few games")} have too few games and ${n(c, "—")} show no FDR-significant difference (${link(h.vault, "segmentMap[*].reading")}).`,
    `- **Disagreements.** ${won} of ${String(h.cells.length)} Task 009 track-record cells favour the model (${link(h.explain, "cells")}); it is one uncorrected interval among many, and the market moved away from the model in those games (see "Where forecasts beat the market").`,
    `- **Prospective.** ${String(h.prospective.powered)} of ${String(h.prospective.lines)} frozen lines have a powered record; the most games scored on any line is ${String(h.prospective.maxScored)} (${link(h.prospective)}).`,
    ...(h.notes ?? []),
    `- **Stage 2.** ${String(h.eligibility.approvedModels)} model signals approved of ${String(h.eligibility.signals - 1)} listed; market consensus is the baseline (${link(h.eligibility)}).`,
  ].join("\n\n");
}

export interface Limits {
  power: Source & { remaining2026: number };
  dataVersion: Source;
  lookahead: Source;
  reproduction: Source;
  prod: Source;
  cadence: Source;
  explain: Source;
  cells: number;
}

export function limitations(l: Limits): string {
  const expected = (l.cells * 0.025).toFixed(1);
  return [
    "## Limitations",
    "- **Era.** The vault is 2006–2009 football. The development seasons (Tasks 005–006, 2021–2025) point the same way, since every model trailed the close, but against the 2025 decision-time market most intervals include zero; neither period is today's game.",
    "- **What the vault cannot test.** It has no injury reports, snap counts or report-time QB data (evaluation plan §3). The injury specialist and the report-time QB adjustment are silent there, so their vault verdicts repeat another model's and say nothing about those signals.",
    "- **The strictest market.** Vault and development verdicts are against the closing line, later than both decision times. The decision-time market exists only where the Odds API feed is backfilled (2025 so far; 2024 → 2020 is pending, Task 001). A model that trades earlier faces a weaker line; only the prospective record tests that.",
    `- **Small gains cannot be ruled out.** The power study puts the games needed for development-sized gains far beyond any dataset we have; the rest of 2026 adds ${String(l.power.remaining2026)} games (${link(l.power)}).`,
    "- **Look-ahead exclusions.** The injury specialist at kickoff − 1 h reads the game's own snap counts (a true leak: who took no snap is known only after the game). qb and v_adjustments at kickoff − 1 h read recorded starters, a proxy for the announced starter that is recorded after the game. Every result that uses them, including Task 009's kickoff − 1 h cells, is direction only. The frozen models were not changed: changing them restarts the prospective record.",
    `- **The vault reproduction fails the pre-registered 1e−12 rule for one model.** It matched every vault-only field (paired test, encompassing test, scorecards) for all 28 lines. Efficiency's development-fitted combination, and so its combination gain, differs; no verdict or segment reading changed (${link(l.reproduction)}). The probable cause is nflverse's re-release of every play-by-play file on 2026-11-17, consistent with the asset timestamps, but it is not proven: the vault run's input files were not kept (${link(l.dataVersion)}). Accepting the conclusions despite this failed rule needs the owner's explicit waiver. Efficiency's combination-gain numbers are marked "not reproduced"; its verdict rests on the paired test. Runs before Task 010 record no input snapshot id, so the earlier data version cannot be restored exactly.`,
    `- **The look-ahead audit has limited reach.** It rebuilds 2025 forecasts only, so the vault-era loaders (1999–2009) are not exercised; its truncation reuses the models' own dating of injury rows and finals, and it does not truncate schedule fields or season-level fits. A clean result over N pairs bounds the leak rate only to about 3/N (${link(l.lookahead, "pairs")}).`,
    "- **Pre-registration rests on commit times.** The 007 plan's commit is 9 seconds before the vault opened, by its local committer date; it was first pushed 22 minutes after the opening. The Task 009 rules were revised twice after the first hand check (disclosed in Task 009).",
    "- **Segment cells carry p- and q-values, not intervals.** The line verdicts carry intervals; the segment map reports mean differences with FDR-adjusted p-values only.",
    `- **Disagreement cells are uncorrected.** With ${String(l.cells)} cells at 95% intervals, about ${expected} would favour the model by chance alone if the cells were independent; they are (model × game) pairs, so the intervals are too narrow and that count is an understatement (${link(l.explain, "cells")}).`,
    `- **The prospective record has barely started.** One game scored at the audit, the Task 010 run log was still empty, and the first outcome was recorded before the Task 010 criteria were committed, when no shadow evaluation existed (${link(l.prod)}).`,
    `- **The live recorder runs far less often than hourly.** GitHub ran its hourly schedule about every 8 hours on its first day, while the kickoff − 1 h window is one hour wide, so most kickoff − 1 h forecasts will be missed and kickoff − 24 h ones recorded late until it runs on time (${link(l.cadence, "scheduledRuns")}).`,
    "- **The reviewer is a Claude model.** The independent review was run by a separate agent on a different Claude model (no other provider's tool is installed). It shares a model family with the author.",
  ].join("\n");
}

export function renderReport(parts: { title: string; intro: string; sections: string[] }): string {
  return [`# ${parts.title}`, parts.intro, ...parts.sections].join("\n\n") + "\n";
}

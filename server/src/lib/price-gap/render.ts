/**
 * Price-gap test — the report as Markdown: counts, the measures with
 * their intervals, and the plan's one line. No venue price appears. Pure.
 */

import type { Measure, Summary } from "./measures.ts";
import type { PriceGapReport } from "./report.ts";

const num = (x: number | null, d = 4): string => (x === null ? "—" : x.toFixed(d));
const ci = (m: Measure): string =>
  m.ci95 === null ? "—" : `${num(m.ci95.lo)} to ${num(m.ci95.hi)}`;
const row = (cells: readonly (string | number)[]): string => `| ${cells.join(" | ")} |`;

function summaryRow(label: string, s: Summary): string {
  return row([
    label,
    s.trades,
    num(s.perDollar.mean),
    ci(s.perDollar),
    num(s.meanNetEdge),
    `${num(s.closingLineValue.mean)} (${String(s.closingLineValue.n)})`,
    ci(s.closingLineValue),
    `${num(s.venueClose.mean)} (${String(s.venueClose.n)})`,
    num(s.pooledPerDollar),
    num(s.paidShare, 2),
    s.capacityContracts,
  ]);
}

/** @param r the report */
export function renderPriceGap(r: PriceGapReport): string {
  const c = r.config;
  const lines = [
    `# Price-gap test: result of ${r.generatedAt}`,
    "",
    `**${r.verdict.status === "interim, no verdict" ? "Interim, no verdict" : `Verdict: ${r.verdict.status}`}.** ${r.verdict.note}. Fewest trades at the primary threshold across the two decision times: ${String(r.verdict.fewestTrades)} (a reading needs ${String(c.firstReadingTrades)}).`,
    "",
    `Plan \`${r.planId}\` (\`${r.plan.path}\`, SHA-256 \`${r.plan.sha256}\`). ${String(c.sizeContracts)} contracts a trade; primary threshold ${num(c.primaryThreshold, 2)} net edge per contract, secondary ${c.secondaryThresholds.map((t) => num(t, 2)).join(" and ")}; consensus at most ${String(c.maxConsensusAgeMinutes)} minutes old; bootstrap seed ${String(c.seed)}, ${String(c.resamples)} resamples by game.`,
    "",
    "## Coverage",
    "",
    `Games with a mapped Polymarket winner contract that have kicked off: ${String(r.kickedOff)}; not settled yet: ${String(r.notSettledYet)}. Eligible at both decision times: ${String(r.eligibleAtBoth)}.`,
    "",
    row([
      "Decision time",
      "Settled",
      "Any stored book",
      "Fresh book",
      "Consensus",
      "Consensus in limit",
      "Eligible",
      "Fillable",
    ]),
    row(["---", "---", "---", "---", "---", "---", "---", "---"]),
    ...r.coverage.map((v) =>
      row([
        v.decision,
        v.settled,
        v.storedBook,
        v.freshBook,
        v.consensus,
        v.consensusWithinLimit,
        v.eligible,
        v.fillable,
      ]),
    ),
    "",
    "Each column counts games and narrows the one before it only where its name says so: a game is eligible when at least one side has a fresh two-sided book, a complete spec, a cost estimate and a consensus within the limit.",
    "",
    ...r.coverage.flatMap((v) => [
      `**${v.decision}.** ${
        v.bestNetEdge === null
          ? "No eligible game, so no net edge to describe."
          : `Larger net edge per contract of each eligible game (descriptive): lowest ${num(v.bestNetEdge.min)}, median ${num(v.bestNetEdge.median)}, highest ${num(v.bestNetEdge.max)} over ${String(v.bestNetEdge.games)} games.`
      } Sides that could not be evaluated: ${
        Object.entries(v.notEvaluable)
          .sort((a, b) => b[1] - a[1])
          .map(([reason, n]) => `${reason} (${String(n)})`)
          .join("; ") || "none"
      }.`,
      "",
    ]),
    "## Measures",
    "",
    "Net profit per dollar staked is the primary measure. Closing-line value and venue close are per contract, with the number of trades they could be computed for in brackets. Capacity is Task 017's central capacity summed over the trades, in contracts.",
    "",
    ...r.results.flatMap((d) => [
      `### ${d.decision}`,
      "",
      row([
        "Threshold",
        "Trades",
        "Profit per dollar",
        "95% interval",
        "Mean net edge at entry",
        "Closing-line value",
        "95% interval",
        "Venue close",
        "Pooled profit per dollar",
        "Share paid",
        "Capacity",
      ]),
      row(["---", "---", "---", "---", "---", "---", "---", "---", "---", "---", "---"]),
      summaryRow(`${num(d.primary.threshold, 2)} (primary)`, d.primary),
      ...d.secondary.map((s) => summaryRow(num(s.threshold, 2), s)),
      "",
      `Robustness (no verdict): without the ${String(d.primary.topMovedTrades)} primary trades whose top of book had moved since the stored book, profit per dollar is ${num(d.primary.perDollarBookCurrent.mean)} (${ci(d.primary.perDollarBookCurrent)}) over ${String(d.primary.perDollarBookCurrent.n)} trades.`,
      "",
    ]),
  ];
  return `${lines.join("\n")}\n`;
}

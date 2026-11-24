/**
 * Task 019 — the scenario report: the standard scenario table of every
 * contract on the week's slate (robustness, decision flips, break-evens),
 * the slate's P&L across joint game outcomes, and the validation notes.
 *
 *   npm run scenario:report -w @mantua/server -- out=../scenario-report
 *
 * Reads only. Every scenario result is hypothetical; nothing is written to
 * a live store and no order is placed. Writes `scenario-report.md` and
 * `scenario-report.json`. In production it runs read-only through
 * `.github/workflows/scenario-report.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gatedSlateAt } from "../lib/risk/slate-read.ts";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { slateCorrelation } from "../lib/exposure/games-read.ts";
import { payoutRuleOf } from "../lib/exposure/rules-read.ts";
import { slateScope } from "../lib/ev/slate.ts";
import { backCheck, NO_CASES_TODAY } from "../lib/scenarios/backcheck.ts";
import { scenarioTableAt } from "../lib/scenarios/read.ts";
import { slateScenarios, type SlateGame, type SlatePosition } from "../lib/scenarios/slate-pnl.ts";
import { paperPortfolio } from "../lib/sizing/portfolio.ts";
import { readSettings } from "../lib/sizing/settings.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const n = (x: number | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);

async function main(): Promise<void> {
  const out = arg("out", "../scenario-report");
  const now = Date.now();
  const { paperCapitalUsd } = readSettings();
  const pf = paperPortfolio(paperCapitalUsd);
  const scope = await slateScope(db, now).catch((e: unknown) => {
    if (/does not exist/.test(errorText(e))) return null;
    throw e;
  });
  const tables: NonNullable<Awaited<ReturnType<typeof scenarioTableAt>>>[] = [];
  for (const id of scope?.contractIds ?? []) {
    const t = await scenarioTableAt(db, id, now, pf);
    if (t) tables.push(t);
  }
  // the slate's positions are the sizes recommended for the slate as a whole (one exposure per game)
  // Tasks 024 and 026: slate sizing uses the exposure check and the risk policy
  const sized = scope ? ((await gatedSlateAt(db, now, pf)).slate?.sized ?? []) : [];
  const positions: SlatePosition[] = [];
  const games = new Map<string, SlateGame>();
  for (const s of sized) {
    const t = tables.find((x) => x.contractId === s.contractId);
    if (!t || t.pHome === null || s.contracts === 0) continue;
    positions.push({
      gameId: t.gameId,
      paysOnHome: t.paysOnHome,
      contracts: s.contracts,
      price: s.dollars / s.contracts,
      notRefunded: 0,
      // Task 029 fix F4-1: settled by the contract's own payout probability, not the raw P(home)
      rule: await payoutRuleOf(db, t.contractId, now),
    });
    games.set(t.gameId, { gameId: t.gameId, pHome: t.pHome });
  }
  // Task 024: games are drawn with the correlation model; the independent figures stay for comparison
  const correlation = scope ? await slateCorrelation(db, [...games.keys()], now) : null;
  const slate = slateScenarios(positions, [...games.values()], {}, correlation);
  const check = backCheck([], NO_CASES_TODAY);
  const count = (label: string) => tables.filter((t) => t.robustness.label === label).length;
  const md = [
    `# Scenario report — ${new Date(now).toISOString()}`,
    "",
    "**Every scenario result is hypothetical.** Scenarios re-run the live pipeline on overridden inputs; nothing is written to a live store and no order is placed.",
    "",
    scope
      ? `${String(scope.games)} games in the next seven days, ${String(scope.contractIds.length)} mapped winner contracts, ${String(tables.length)} with a scenario table.`
      : "This database has no venue tables: no slate to run scenarios on.",
    "",
    "## Robustness",
    "",
    `Robust ${String(count("robust"))}, mixed ${String(count("mixed"))}, fragile ${String(count("fragile"))}, not applicable ${String(count("not applicable"))} (the base case's net EV is not positive).`,
    "",
    ...(tables.length
      ? [
          "| Contract | Base label | Base net EV | Robustness | Decision flips | Break-even price move (¢) | Break-even probability shift |",
          "| --- | --- | --- | --- | --- | --- | --- |",
          ...tables.map(
            (t) =>
              `| ${t.contractId.slice(0, 14)}… | ${t.base.label} | ${n(t.base.netEvPerContract)} | ${t.robustness.label} | ${String(t.flips.length)} | ${n(t.breakEven.priceMoveCents)} | ${n(t.breakEven.probabilityShift)} |`,
          ),
          "",
          "Standard scenarios skipped for every contract, with the reason:",
          "",
          ...[...new Set(tables.flatMap((t) => t.skipped.map((s) => `- ${s.id}: ${s.reason}`)))],
          "",
        ]
      : []),
    "## Slate P&L across joint game outcomes",
    "",
    positions.length === 0
      ? "No position is recommended or held, so the slate has no P&L to distribute."
      : "| Scenario | Method | Expected P&L | P(loss) | Worst case | Bad week (5th percentile) |\n| --- | --- | --- | --- | --- | --- |",
    ...(positions.length
      ? slate.map(
          (s) =>
            `| ${s.id} | ${s.method} | ${String(s.expectedPnl)} | ${String(s.probabilityOfLoss)} | ${String(s.worstCase)} | ${String(s.badWeek)} |`,
        )
      : []),
    "",
    slate.at(0)?.flags.at(0) ?? "",
    ...(slate.at(0)?.correlated
      ? [
          "",
          `With correlation model version ${String(slate.at(0)?.correlated?.modelVersion)}: bad week ${String(slate.at(0)?.correlated?.badWeek)}, expected loss beyond it ${String(slate.at(0)?.correlated?.expectedShortfall)}, probability of loss ${String(slate.at(0)?.correlated?.probabilityOfLoss)}.`,
        ]
      : []),
    "",
    "## Validation",
    "",
    "- The base scenario is the live result: with no overrides the engine passes the live inputs to the same functions (tested).",
    `- Back-check of information scenarios against the closing market: ${String(check.n)} cases. ${check.note ? `${check.note.charAt(0).toUpperCase()}${check.note.slice(1)}.` : `Mean error ${n(check.meanError)}, mean absolute error ${n(check.meanAbsError)}.`}`,
    "",
  ];
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "scenario-report.md"), md.join("\n"));
  writeFileSync(
    join(out, "scenario-report.json"),
    `${JSON.stringify({ generatedAt: new Date(now).toISOString(), hypothetical: true, tables, slate, backCheck: check }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify({
      tables: tables.length,
      robust: count("robust"),
      fragile: count("fragile"),
      mixed: count("mixed"),
      positions: positions.length,
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });

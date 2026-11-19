/**
 * Task 007 — the power analysis and the closing-line-value check, from
 * development data only (never the vault).
 *
 *   npm run evidence:power -w @mantua/server -- [data=<nflverse cache dir>] [out=../docs/benchmarks]
 *
 * Builds every candidate's walk-forward forecasts for 2021–2025 at both
 * decision times, estimates the per-game spread of each test statistic,
 * and turns it into games needed and smallest detectable effects for the
 * vault and the prospective window. Closing line value runs on 2025, the
 * only development season with a decision-time market (Task 001).
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { db } from "../db/client.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { MarketConsensusForecaster } from "../lib/benchmark/market-forecaster.ts";
import { f, table } from "../lib/calibration/md-kit.ts";
import { clvTest } from "../lib/evidence/clv.ts";
import { marketRows } from "../lib/evidence/evaluate.ts";
import { median, powerMd, sigmaLine, sigmaMd } from "../lib/evidence/power-study.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { DEV_SETUP } from "../lib/vault/frozen.ts";
import { build, LABEL, MODES, rowsOf } from "./evidence-shared.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const dev = await build(await loadModelData(dir), DEV_SETUP);
  const sigmas = MODES.flatMap((mode) =>
    [...dev.forecasts[mode].byModel.keys()].map((m) =>
      sigmaLine(m, LABEL[mode], marketRows(rowsOf(dev, mode, m))),
    ),
  );
  const s2026 = parseCanonicalGames(readFileSync(join(dir, "games.csv"), "utf8"), new Set([2026]));
  const remaining = s2026.filter((g) => g.homeScore === null).length + 13;
  const counts = [
    { label: "vault, regular season with a closing line (approx.)", n: 889 },
    { label: "prospective, rest of 2026 incl. playoffs", n: remaining },
    { label: "one full season", n: 285 },
    { label: "three full seasons", n: 855 },
  ];
  const family = 14 * 2 * 3;
  const sigmaGain = median(sigmas.flatMap((s) => (s.gainSd === null ? [] : [s.gainSd])));
  const sigmaPaired = median(sigmas.map((s) => s.pairedSd));
  const ids = dev.data.ctx.games.filter((g) => g.season === 2025).map((g) => g.gameId);
  const { loader, version } = await loadConsensus(db, ids);
  const clvRows: string[][] = [];
  for (const mode of MODES) {
    const market = new MarketConsensusForecaster(
      loader,
      { kind: "offset", hoursBefore: mode === "report" ? 24 : 1 },
      version,
    );
    const at = new Map<string, number>();
    for (const g of dev.data.ctx.games.filter((x) => x.season === 2025)) {
      const p = await market.predict(
        g.gameId,
        g.kickoffMs - (mode === "report" ? 24 : 1) * 3_600_000,
      );
      if (p) at.set(g.gameId, p.pHomeWin);
    }
    for (const m of dev.forecasts[mode].byModel.keys()) {
      const rows = rowsOf(dev, mode, m).flatMap((r) => {
        const d = at.get(r.gameId);
        return r.season === 2025 && d !== undefined && r.pMarket !== null
          ? [{ pModel: r.p, pDecision: d, pClose: r.pMarket }]
          : [];
      });
      const c = clvTest(rows);
      clvRows.push([
        m,
        LABEL[mode],
        String(c?.n ?? 0),
        c ? `${f(c.slope, 3)} [${f(c.ci[0], 3)}, ${f(c.ci[1], 3)}]` : "—",
        f(c?.p, 3),
        f(c?.towardShare, 3),
        c ? f(2.4865 * c.se * Math.sqrt(c.n / remaining), 3) : "—",
      ]);
    }
  }
  const now = new Date();
  const out = join(
    resolve(arg("out", "../docs/benchmarks")),
    `power-007-${now.toISOString().slice(0, 10)}`,
  );
  mkdirSync(out, { recursive: true });
  const md = [
    `# Task 007 power analysis (${now.toISOString()})`,
    ``,
    `Development data only: walk-forward forecasts 2021–2025, closing line as the market. The vault was not read. ${String(remaining)} games remain in 2026 (regular season plus 13 playoff games).`,
    ``,
    `## Per-game spread, every candidate`,
    ``,
    sigmaMd(sigmas),
    ``,
    `## Combination gain (the verdict's information test)`,
    ``,
    powerMd("Log-loss gain from adding the model to the market", {
      sigma: sigmaGain,
      deltas: [0.001, 0.002, 0.003, 0.005],
      counts,
      family,
      sides: 1,
    }),
    ``,
    `## Model against the market (the "market is more reliable" test)`,
    ``,
    powerMd("Model log loss minus market log loss", {
      sigma: sigmaPaired,
      deltas: [0.005, 0.01, 0.02, 0.03],
      counts,
      family,
      sides: 2,
    }),
    ``,
    `## Closing line value, 2025 (development season, not a vault result)`,
    ``,
    table(
      [
        "Candidate",
        "Decision",
        "Games",
        "Slope of move on disagreement [95%]",
        "p (one-sided)",
        "Share moving toward the model",
        `Smallest detectable slope on ${String(remaining)} games (α 0.05, 80%)`,
      ],
      clvRows,
    ),
    ``,
  ].join("\n");
  writeFileSync(join(out, "report.md"), md);
  writeFileSync(
    join(out, "run.json"),
    `${JSON.stringify({ createdAt: now.toISOString(), remaining2026: remaining, family, sigmaGain, sigmaPaired, sigmas, counts }, null, 2)}\n`,
  );
  console.log(md);
  console.log(`written: ${out}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
  });

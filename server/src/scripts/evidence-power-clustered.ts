/**
 * Track B4 follow-up — the Task 007 power study with games grouped by NFL
 * week. Development data only, exactly as `evidence-power.ts`: walk-forward
 * forecasts 2021–2025 against the closing line (never the vault), and the
 * 2025 Odds API consensus for closing line value.
 *
 *   npm run evidence:power-clustered -w @mantua/server -- [data=<nflverse cache dir>] [out=../docs/benchmarks]
 *
 * Writes power-clustered-<date>/report.md and run.json. Reads only.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { db } from "../db/client.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { MarketConsensusForecaster } from "../lib/benchmark/market-forecaster.ts";
import { f, table } from "../lib/calibration/md-kit.ts";
import { marketRows } from "../lib/evidence/evaluate.ts";
import {
  clusteredSigma,
  clusteredTargets,
  clvDesignEffect,
  medianOf,
} from "../lib/evidence/power-clustered.ts";
import { median, sigmaLine } from "../lib/evidence/power-study.ts";
import { DEV_SETUP } from "../lib/vault/frozen.ts";
import { build, LABEL, MODES, rowsOf } from "./evidence-shared.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const dev = await build(await loadModelData(dir), DEV_SETUP);
  const weekKey = new Map(
    dev.data.ctx.games.map((g) => [
      g.gameId,
      `${String(g.season)}-W${String(g.week).padStart(2, "0")}`,
    ]),
  );
  const weekOf = (id: string) => weekKey.get(id) ?? `game-${id}`;

  const lines = MODES.flatMap((mode) =>
    [...dev.forecasts[mode].byModel.keys()].map((m) => {
      const rows = marketRows(rowsOf(dev, mode, m));
      return {
        sigma: sigmaLine(m, LABEL[mode], rows),
        clus: clusteredSigma(m, LABEL[mode], rows, weekOf),
      };
    }),
  );
  const sigmaGain = median(lines.flatMap((l) => (l.sigma.gainSd === null ? [] : [l.sigma.gainSd])));
  const sigmaPaired = median(lines.map((l) => l.sigma.pairedSd));
  const deffGain = lines.flatMap((l) => (l.clus.gain ? [l.clus.gain.deff] : []));
  const deffPaired = lines.flatMap((l) => (l.clus.paired ? [l.clus.paired.deff] : []));

  // Closing line value, 2025, both lines from the Odds API consensus as in Task 007.
  const games2025 = dev.data.ctx.games.filter((g) => g.season === 2025);
  const { loader, version } = await loadConsensus(
    db,
    games2025.map((g) => g.gameId),
  );
  const clvLines: { model: string; mode: string; n: number; clusters: number; deff: number }[] = [];
  for (const mode of MODES) {
    const hours = mode === "report" ? 24 : 1;
    const market = new MarketConsensusForecaster(
      loader,
      { kind: "offset", hoursBefore: hours },
      version,
    );
    const at = new Map<string, number>();
    for (const g of games2025) {
      const p = await market.predict(g.gameId, g.kickoffMs - hours * 3_600_000);
      if (p) at.set(g.gameId, p.pHomeWin);
    }
    for (const m of dev.forecasts[mode].byModel.keys()) {
      const picked = rowsOf(dev, mode, m).flatMap((r) => {
        const d = at.get(r.gameId);
        return r.season === 2025 && d !== undefined && r.pMarket !== null
          ? [{ row: { pModel: r.p, pDecision: d, pClose: r.pMarket }, week: weekOf(r.gameId) }]
          : [];
      });
      const c = clvDesignEffect(
        picked.map((p) => p.row),
        picked.map((p) => p.week),
      );
      if (c) clvLines.push({ model: m, mode: LABEL[mode], ...c });
    }
  }
  const deffClv = clvLines.map((c) => c.deff);

  const weekSizes = [...new Set(weekKey.values())].map(
    (w) => [...weekKey.values()].filter((x) => x === w).length,
  );
  const meanWeekSize = weekSizes.reduce((s, x) => s + x, 0) / weekSizes.length;
  const targets = clusteredTargets({
    sigmaGain,
    sigmaPaired,
    deffGain,
    deffPaired,
    deffClv,
    meanWeekSize,
  });

  const now = new Date();
  const out = join(
    resolve(arg("out", "../docs/benchmarks")),
    `power-clustered-${now.toISOString().slice(0, 10)}`,
  );
  mkdirSync(out, { recursive: true });
  const md = [
    `# Task 007 power study, games grouped by week (${now.toISOString()})`,
    ``,
    `Development data only, as in \`power-007-2026-11-19\`: walk-forward forecasts 2021–2025 against the closing line; closing line value on 2025 with the Odds API consensus. The vault was not read. The cluster is the NFL season-week (mean ${f(meanWeekSize, 1)} games). Design effect = cluster-robust variance ÷ independent variance (Liang–Zeger; for closing line value, the squared ratio of week-resampled to game-resampled interval widths).`,
    ``,
    `**This computes; it decides nothing.** The registered targets (D-163 C-4) are the owner's.`,
    ``,
    `## Targets`,
    ``,
    table(
      [
        "Test",
        "Registered",
        "Median design effect",
        "Largest",
        "Independent n (this run)",
        "Clustered n",
        "Weeks needed",
      ],
      targets.map((t) => [
        t.test,
        String(t.registered),
        f(t.medianDeff, 3),
        f(t.maxDeff, 3),
        t.clustered ? String(t.clustered.independentN) : "—",
        t.clustered ? String(t.clustered.n) : String(t.scaled),
        t.clustered ? String(t.clustered.clusters) : String(Math.ceil(t.scaled / meanWeekSize)),
      ]),
    ),
    ``,
    `## Design effect per candidate`,
    ``,
    table(
      ["Candidate", "Decision", "Games", "Weeks", "Paired loss deff", "Gain games", "Gain deff"],
      lines.map((l) => [
        l.clus.model,
        l.clus.mode,
        String(l.clus.paired?.n ?? 0),
        String(l.clus.paired?.clusters ?? 0),
        f(l.clus.paired?.deff, 3),
        String(l.clus.gain?.n ?? 0),
        f(l.clus.gain?.deff, 3),
      ]),
    ),
    ``,
    `## Closing line value, 2025`,
    ``,
    table(
      ["Candidate", "Decision", "Games", "Weeks", "Slope deff"],
      clvLines.map((c) => [c.model, c.mode, String(c.n), String(c.clusters), f(c.deff, 3)]),
    ),
    ``,
  ].join("\n");
  writeFileSync(join(out, "report.md"), md);
  writeFileSync(
    join(out, "run.json"),
    `${JSON.stringify(
      {
        createdAt: now.toISOString(),
        consensusVersion: version,
        meanWeekSize,
        sigmaGain,
        sigmaPaired,
        medianDeff: {
          gain: medianOf(deffGain),
          paired: medianOf(deffPaired),
          clv: medianOf(deffClv),
        },
        targets,
        lines: lines.map((l) => l.clus),
        clv: clvLines,
      },
      null,
      2,
    )}\n`,
  );
  console.log(md);
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => process.exit());

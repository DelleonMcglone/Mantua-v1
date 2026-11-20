/**
 * Task 008 — turning one decision time's results into the stored run
 * (fold lines without per-game maps, weight swings between consecutive
 * folds, the shadow-mode rule on each held-out set) and writing the run,
 * the report and the version registry.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { promotion } from "../lib/synthesis/promotion.ts";
import { emptyRegistry, weightSwings, type Registry } from "../lib/synthesis/registry.ts";
import { reportMd } from "../lib/synthesis/report-md.ts";
import type { ModeRun, SynthesisRun } from "../lib/synthesis/report-types.ts";
import type { ModeResult } from "./synthesis-mode.ts";

const STACKING = ["unregularized stacking", "shrunk stacking"] as const;

/** The committed synthesis version registry. */
export const REGISTRY_PATH = resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "docs/synthesis/registry.json",
);

export function toModeRun(r: ModeResult, productionId: string): ModeRun {
  const folds = r.study.folds.map((x) => ({
    test: x.test,
    method: x.method,
    trainSeasons: x.trainSeasons,
    lambda: x.lambda,
    weights: x.weights,
    cv: x.cv,
    games: x.predictions.size,
  }));
  const swings = STACKING.flatMap((method) => {
    const fs = folds.filter((x) => x.method === method).sort((a, b) => a.test - b.test);
    return fs.slice(1).map((x, i) => ({
      method,
      from: fs[i].test,
      to: x.test,
      swings: weightSwings(fs[i].weights, x.weights),
    }));
  });
  const promo = r.sets.flatMap((s) =>
    ["synthesis (gate applied)", `${r.study.choice.chosen} (nine admitted, gate off)`].flatMap(
      (name) => {
        const card = s.cards.find((c) => c.meta.forecaster === name);
        const vs = s.vsMarket[name];
        return card && vs ? [{ set: s.label, forecaster: name, result: promotion(card, vs) }] : [];
      },
    ),
  );
  return {
    decision: r.decision,
    gate: r.gate,
    studyModels: r.studyModels,
    choice: r.study.choice,
    folds,
    swings,
    best: Object.fromEntries([...r.study.best].map(([k, v]) => [String(k), v])),
    sets: r.sets,
    promotion: promo,
    productionId,
  };
}

export function readRegistry(path: string): Registry {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Registry) : emptyRegistry();
}

/** Writes run.json and report.md under `dir`, and the registry. */
export function writeAll(
  dir: string,
  run: SynthesisRun,
  registryPath: string,
  registry: Registry,
): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
  writeFileSync(join(dir, "report.md"), `${reportMd(run)}\n`);
  mkdirSync(dirname(registryPath), { recursive: true });
  writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
}

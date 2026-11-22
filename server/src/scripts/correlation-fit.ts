/**
 * Task 024 — fit the correlation model from stored history and print it.
 *
 *   npm run correlation:fit -w @mantua/server                 (print the fit; nothing is written)
 *   npm run correlation:fit -w @mantua/server -- write=1      (append it as the next version when it differs)
 *
 * The model is a versioned file, `docs/exposure/correlation-model.json`.
 * A fit whose estimates equal the latest version's adds nothing; one
 * that differs is appended as the next version, and a sign flip against
 * the version before is reported. Refit after each completed NFL week.
 * Reads only; never a vault season.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { MODEL_URL, signFlips, type CorrelationModel } from "../lib/exposure/correlation-model.ts";
import { fitCorrelation } from "../lib/exposure/correlation.ts";
import { gameErrors, HISTORY_SOURCE } from "../lib/exposure/history-read.ts";
import { exposureSettingsAt, readExposureSettings } from "../lib/exposure/settings.ts";

const NOTE =
  "The versioned correlation model (Task 024): how game results move together, estimated from model errors out of sample (never a vault season), each estimate shrunk toward zero by walk-forward validation. Never edit a version: a refit that differs is appended. `rho` is the estimate in use.";

async function main(): Promise<void> {
  const now = Date.now();
  const s = exposureSettingsAt(readExposureSettings(), now);
  const games = await gameErrors(db, now);
  if (games.length === 0)
    throw new Error("no finished game with a consensus before kickoff is stored");
  const estimates = fitCorrelation(games, s.correlation);
  const path = fileURLToPath(MODEL_URL);
  type Stored = Omit<CorrelationModel, "fittedAt"> & { fittedAt: string };
  const doc = existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as { note: string; versions: Stored[] })
    : { note: NOTE, versions: [] as Stored[] };
  const last = doc.versions.at(-1);
  const same = last !== undefined && JSON.stringify(last.estimates) === JSON.stringify(estimates);
  const next: Stored = {
    version: (last?.version ?? 0) + 1,
    fittedAt: new Date(now).toISOString(),
    data: {
      source: HISTORY_SOURCE,
      seasons: [...new Set(games.map((g) => g.season))],
      games: games.length,
      from: games.at(0)?.gameId ?? "",
      to: games.at(-1)?.gameId ?? "",
    },
    estimates,
  };
  const write = process.argv.includes("write=1") && !same;
  if (write) {
    doc.versions.push(next);
    writeFileSync(path, `${JSON.stringify({ note: doc.note, versions: doc.versions }, null, 2)}\n`);
  }
  const all = [...doc.versions, ...(write || same ? [] : [next])].map((v) => ({
    ...v,
    fittedAt: Date.parse(v.fittedAt),
  }));
  console.log(
    JSON.stringify(
      {
        games: games.length,
        seasons: next.data.seasons,
        estimates,
        sameAsLatest: same,
        written: write ? next.version : null,
        signFlips: same ? [] : signFlips(all, next.version),
      },
      null,
      2,
    ),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });

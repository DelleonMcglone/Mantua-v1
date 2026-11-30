/**
 * Where the heavy-favourite shortfall comes from, on nflverse's games.csv
 * (https://github.com/nflverse/nfldata, data/games.csv).
 *
 *   npm run benchmark:favourite-source -w @mantua/server -- <path to games.csv> [from=2008] [through=2025]
 *
 * Prints the report of lib/benchmark/favourite-source.ts. Reads one file,
 * writes nothing.
 */

import { readFileSync } from "node:fs";

import { readCsv } from "../lib/adjust/csv.ts";
import {
  favouriteSource,
  parseSourceGames,
  renderFavouriteSource,
} from "../lib/benchmark/favourite-source.ts";
import { DEFAULT_RESAMPLES, DEFAULT_SEED } from "../lib/calibration/bootstrap.ts";

function main(): void {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.includes("="));
  const named = (k: string, fallback: number): number => {
    const v = args.find((a) => a.startsWith(`${k}=`));
    return v ? Number(v.slice(k.length + 1)) : fallback;
  };
  if (!file) throw new Error("usage: favourite-source.ts <games.csv> [from=2008] [through=2025]");
  const games = parseSourceGames(readCsv(readFileSync(file, "utf8")), named("through", 2025));
  console.log(
    renderFavouriteSource(
      favouriteSource(games, named("from", 2008), {
        seed: DEFAULT_SEED,
        resamples: DEFAULT_RESAMPLES,
      }),
    ),
  );
}

main();

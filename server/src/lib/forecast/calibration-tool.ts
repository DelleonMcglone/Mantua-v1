/**
 * Task 119 — `mantua_forecast_calibration`: how Mantua's own forecasts
 * have held up, for the chats.
 *
 * Input: `league` (default nfl), `modelVersion` (optional). Output: the
 * period and sample in GAMES (one forecast a game: calibration-games.ts),
 * ten 10-point bins of predicted against observed for the home team (each
 * marked `enough` against the autonomy rule's minimum per band), the Brier
 * score of Mantua and of the reference price on the SAME games with the
 * 95% interval of their difference and a label that names a direction
 * only when the sample is large enough and the interval excludes zero,
 * the games per model version, and a note. Forecasts are logged before
 * kickoff and scored after the game, so out of sample by construction.
 * The record is the estimator's: shadow and checkpoint rows are left out,
 * and a model served from the live store is scored there, not here.
 * Read-only.
 */
import { z } from "zod";
import { AUTONOMY_RULES } from "./autonomy-config.ts";
import { ownRows, pendingGames, settledGames } from "./calibration-games.ts";
import { pairScores, type PairScores } from "./calibration-pair.ts";
import { calibrationBins, referenceBpsOf, type ScoredRecord } from "./scoring.ts";

export interface CalibrationSummary {
  /** `unknown_version`: the league has a record, but none under that version. */
  status: "ok" | "insufficient_data" | "unknown_version";
  generatedAt: string;
  league: string;
  /** The version asked for, or null for every version together. */
  modelVersion: string | null;
  period: { from: string; to: string } | null;
  sample: {
    games: number;
    matched: number;
    pending: number;
    minPerBand: number;
    minToCompare: number;
  } | null;
  scores: PairScores | null;
  bins: {
    fromBps: number;
    toBps: number;
    count: number;
    meanPredictedBps: number | null;
    hitRateBps: number | null;
    enough: boolean;
  }[];
  /** Most games first; a version is a hash of the prompt, tools and weights. */
  modelVersions: { version: string; games: number }[];
  note: string;
}

const NOTE =
  "The record of Mantua's estimator: one forecast a game (the last before kickoff), scored after the game, for the home team. Brier is lower-is-better and both scores are on the same games; scores.label says whether their difference can be told from chance, and only it may name a direction. A band marked not enough has too few games to read. Shadow models, and a model served from the live store, are scored separately and are not in this record. A record of past forecasts, not a prediction.";

/**
 * @param all the scored ledger (readScoredRecords)
 * @param now the time of the call, ms
 * @param opts the league (default nfl) and, optionally, one model version
 */
export function calibrationSummary(
  all: readonly ScoredRecord[],
  now: number,
  opts: { league?: string; modelVersion?: string } = {},
): CalibrationSummary {
  const league = opts.league ?? "nfl";
  const inLeague = ownRows(all, league);
  const rows = inLeague.filter(
    (r) => opts.modelVersion === undefined || r.modelVersion === opts.modelVersion,
  );
  const games = settledGames(rows);
  const base = {
    generatedAt: new Date(now).toISOString(),
    league,
    modelVersion: opts.modelVersion ?? null,
  };
  if (games.length === 0) {
    const unknown = opts.modelVersion !== undefined && settledGames(inLeague).length > 0;
    return {
      ...base,
      status: unknown ? "unknown_version" : "insufficient_data",
      period: null,
      sample: null,
      scores: null,
      bins: [],
      modelVersions: [],
      note: unknown
        ? "No settled game is recorded under that model version. Versions here are hashes listed by a call without modelVersion; they are not the version number an analysis shows."
        : "No settled forecasts on record yet for this selection, so there is nothing to calibrate against.",
    };
  }
  const matched = games.filter((r) => referenceBpsOf(r) !== null);
  const times = games.map((r) => r.eventStartsAt.getTime());
  const versions = new Map<string, number>();
  for (const r of games) versions.set(r.modelVersion, (versions.get(r.modelVersion) ?? 0) + 1);
  const { minSettledPerBand: minPerBand, minSettledPerLeague: minToCompare } = AUTONOMY_RULES;
  return {
    ...base,
    status: "ok",
    period: {
      from: new Date(Math.min(...times)).toISOString(),
      to: new Date(Math.max(...times)).toISOString(),
    },
    sample: {
      games: games.length,
      matched: matched.length,
      pending: pendingGames(rows),
      minPerBand,
      minToCompare,
    },
    scores: pairScores(matched, minToCompare),
    bins: calibrationBins(games).map((b) => ({
      ...b,
      toBps: b.fromBps + 1000,
      enough: b.count >= minPerBand,
    })),
    modelVersions: [...versions]
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
      .map(([version, n]) => ({ version, games: n })),
    note: NOTE,
  };
}

const input = z
  .object({
    league: z.enum(["nfl"]).optional(),
    modelVersion: z.string().trim().min(1).max(64).nullish(),
  })
  .strict();

/**
 * @param deps the ledger read
 * @param raw the tool input
 * @param now the time of the call, ms
 */
export async function forecastCalibrationTool(
  deps: { read: () => Promise<ScoredRecord[]> },
  raw: unknown,
  now: number,
): Promise<Record<string, unknown>> {
  const parsed = input.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new Error(
      `mantua_forecast_calibration: invalid input — ${parsed.error.issues.map((i) => i.message).join("; ")}`,
    );
  }
  const { league, modelVersion } = parsed.data;
  const opts = { ...(league ? { league } : {}), ...(modelVersion ? { modelVersion } : {}) };
  return { ...calibrationSummary(await deps.read(), now, opts) };
}

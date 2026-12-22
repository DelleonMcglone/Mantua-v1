import { verifyEvaluationDataset, type FeatureDataset } from "../data-sources/features.ts";
import { featureSource } from "../data-sources/feature-rights.ts";
import { r2 } from "../exposure/types.ts";
import {
  calibration,
  gameRisk,
  label,
  liquidity,
  moneyline,
  type DepthQuote,
  type Holding,
  type Result,
} from "./sport-metrics.ts";

export interface Evidence {
  eventId: string;
  asOf: string;
  result?: Result;
  // A previously recorded prediction, never an instruction to fit or run a model.
  forecast?: {
    version: string;
    availableAt: number;
    probabilities: readonly number[];
    sources: readonly string[];
  };
  quotes?: readonly DepthQuote[];
  // Omitted = unknown. An explicit empty snapshot means no open holdings.
  portfolio?: { at: number; positions: readonly Holding[] };
}
export interface ReportOptions {
  reportAt: number;
  maxLineAgeMs: number;
  maxQuoteAgeMs: number;
  sizeContracts: number;
}

const identity = (eventId: string, asOf: string) => JSON.stringify([eventId, asOf]);

/** One book and one checkpoint per game in a cohort. Labels are used only
 * after selecting the historical prices. No forecasts or orders are created. */
export function sportReport(
  dataset: FeatureDataset,
  evidence: readonly Evidence[],
  options: ReportOptions,
) {
  verifyEvaluationDataset(dataset);
  const { reportAt, maxLineAgeMs, maxQuoteAgeMs, sizeContracts } = options;
  if (
    ![reportAt, maxLineAgeMs, maxQuoteAgeMs, sizeContracts].every(Number.isFinite) ||
    maxLineAgeMs < 0 ||
    maxQuoteAgeMs < 0 ||
    sizeContracts <= 0
  )
    throw new Error("Invalid report settings");
  const byKey = new Map(evidence.map((e) => [identity(e.eventId, e.asOf), e]));
  if (byKey.size !== evidence.length) throw new Error("Duplicate report evidence");
  const unmatched = new Set(byKey.keys());
  const games = dataset.rows.map((row) => {
    const market = moneyline(row.league);
    const at = Date.parse(row.asOf);
    if (!(at <= reportAt) || row.pricesBps.length !== market.sides.length)
      throw new Error("Invalid checkpoint");
    const key = identity(row.eventId, row.asOf);
    const extra = byKey.get(key);
    unmatched.delete(key);
    const result = extra?.result;
    if (result) featureSource(result.source, row.league, "evaluation");
    if (result && result.providerEventId !== row.providerEventId)
      throw new Error("Result identity mismatch");
    const outcome = result ? label(market, result, Date.parse(row.kickoff), reportAt) : "wait";
    const forecast = extra?.forecast;
    if (forecast) {
      if (
        !forecast.version ||
        !forecast.sources.length ||
        !Number.isFinite(forecast.availableAt) ||
        forecast.availableAt > at ||
        forecast.probabilities.length !== market.sides.length ||
        forecast.probabilities.some((p) => !Number.isFinite(p) || p < 0 || p > 1) ||
        Math.abs(forecast.probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-9
      )
        throw new Error("Invalid or future forecast");
      for (const source of forecast.sources) featureSource(source, row.league, "evaluation");
    }
    const positions = extra?.portfolio;
    if (positions && positions.at !== at) throw new Error("Portfolio cutoff mismatch");
    const risk = positions ? gameRisk(market, row.eventId, at, positions.positions) : null;
    const account = positions?.positions.at(0);
    const seen = new Set<string>();
    const quotes = (extra?.quotes ?? []).map((q) => {
      const quoteKey = JSON.stringify([q.source, q.contractId]);
      if (q.eventId !== row.eventId || seen.has(quoteKey)) throw new Error("Ambiguous depth quote");
      seen.add(quoteKey);
      featureSource(q.source, row.league, "evaluation");
      return {
        source: q.source,
        contractId: q.contractId,
        side: q.side,
        ...liquidity(q, market, at, maxQuoteAgeMs, sizeContracts),
      };
    });
    return {
      row,
      market,
      outcome,
      risk,
      quotes,
      forecast,
      account: account ? JSON.stringify([account.accountType, account.accountId]) : null,
      stale: row.lineAgeMs > maxLineAgeMs,
    };
  });
  if (unmatched.size) throw new Error("Unmatched evidence");
  const groups = new Map<string, typeof games>();
  for (const game of games) {
    const { league, source, book, kind, leadMs } = game.row;
    const group = JSON.stringify([league, game.market.market, source, book, kind, leadMs]);
    const items = groups.get(group) ?? [];
    if (items.some((x) => x.row.eventId === game.row.eventId))
      throw new Error("Duplicate game at horizon");
    items.push(game);
    groups.set(group, items);
  }
  const reports = [...groups.values()].map((items) => {
    const { market, row } = items[0];
    const scored = items.filter((g) => !g.stale && typeof g.outcome === "number");
    const scores = market.sides.map((side, i) => ({
      side,
      ...calibration(
        scored.map((g) => ({
          p: g.row.pricesBps[i] / 10000,
          y: g.outcome === i ? 1 : 0,
        })),
      ),
    }));
    const versions = new Set(scored.flatMap((g) => (g.forecast ? [g.forecast.version] : [])));
    const paired = [...versions].map((version) => {
      const matched = scored.flatMap((g) =>
        g.forecast?.version === version ? [{ game: g, p: g.forecast.probabilities }] : [],
      );
      const sides = market.sides.map((side, i) => {
        const reference = calibration(
          matched.map(({ game }) => ({
            p: game.row.pricesBps[i] / 10000,
            y: game.outcome === i ? 1 : 0,
          })),
        );
        const model = calibration(
          matched.map(({ game, p }) => ({ p: p[i], y: game.outcome === i ? 1 : 0 })),
        );
        return { side, reference, model };
      });
      return { version, n: matched.length, sides };
    });
    const depth = items.flatMap((g) => g.quotes);
    const fills = depth.filter((q) => q.displayed !== undefined);
    const spreads = fills.flatMap((q) => (typeof q.spread === "number" ? [q.spread] : []));
    const liquiditySummary = {
      quotes: depth.length,
      usableQuotes: fills.length,
      twoSided: spreads.length,
      full: fills.filter((q) => q.state === "full").length,
      partial: fills.filter((q) => q.state === "partial").length,
      meanSpread: spreads.length ? spreads.reduce((a, b) => a + b, 0) / spreads.length : null,
      meanDisplayed: fills.length
        ? fills.reduce((a, b) => a + b.displayed, 0) / fills.length
        : null,
    };
    return {
      market,
      source: row.source,
      book: row.book,
      kind: row.kind,
      leadMs: row.leadMs,
      coverage: {
        events: items.length,
        scored: scored.length,
        stale: items.filter((g) => g.stale).length,
        void: items.filter((g) => g.outcome === "void").length,
        waiting: items.filter((g) => g.outcome === "wait").length,
        missingDepth: items.filter((g) => !g.quotes.length).length,
      },
      scores,
      paired,
      liquidity: liquiditySummary,
      events: items.map((g) => ({
        eventId: g.row.eventId,
        asOf: g.row.asOf,
        stale: g.stale,
        outcome: g.outcome,
        quotes: g.quotes,
        risk: g.risk,
      })),
    };
  });
  // One copy per event, even with multiple reference books and horizons.
  // A cohort is not a complete account statement.
  const snapshots = new Map<string, Map<string, (typeof games)[number]>>();
  for (const game of games) {
    const group = JSON.stringify([game.row.league, game.market.market, game.row.asOf]);
    const unique = snapshots.get(group) ?? new Map<string, typeof game>();
    unique.set(game.row.eventId, game);
    snapshots.set(group, unique);
  }
  const exposure = [...snapshots.values()].map((unique) => {
    const list = [...unique.values()];
    const { market, row } = list[0];
    const scope = {
      league: market.league,
      market: market.market,
      asOf: row.asOf,
      events: list.length,
    };
    const accounts = new Set(list.flatMap((g) => (g.account ? [g.account] : [])));
    if (accounts.size > 1) throw new Error("Mixed accounts in risk snapshot");
    if (list.some((g) => !g.risk)) return { ...scope, state: "incomplete" as const };
    const costs = list.map((g) => g.risk?.cost ?? 0);
    const cost = costs.reduce((a, b) => a + b, 0);
    return {
      ...scope,
      state: "covered" as const,
      cost: r2(cost),
      largestGameShare: cost ? Math.max(...costs) / cost : null,
      lossBound: r2(list.reduce((s, g) => s + (g.risk?.lossBound ?? 0), 0)),
    };
  });
  return {
    version: "sport-moneyline-v1",
    datasetHash: dataset.datasetHash,
    options: { ...options },
    reports,
    exposure,
  };
}

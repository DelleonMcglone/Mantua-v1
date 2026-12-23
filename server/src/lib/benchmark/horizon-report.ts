import { refuseTrialInputs } from "../data-sources/rights-registry.ts";
import {
  checkWindow,
  windowObservation,
  type Estimate,
  type ProspectiveWindow,
  type Observation,
  type Scheduled,
} from "./prospective-window.ts";
import { clusterBootstrapStatsCi } from "../calibration/cluster-bootstrap.ts";
import { expectedCalibrationError } from "../calibration/reliability.ts";
import { brier, logLoss, type Pair } from "../calibration/scores.ts";
import { proposal } from "../experiments/prospective-plan.ts";
import { calibration, label, liquidity, moneyline } from "./sport-metrics.ts";

export type { Observation, Scheduled } from "./prospective-window.ts";
interface Scored {
  week: string;
  specialist: Pair;
  blend: Pair;
  market: Pair;
  clv: number | null;
}

function valid(x: Estimate | null, at: number): x is Estimate {
  return (
    !!x &&
    !!x.source.trim() &&
    Number.isFinite(x.p) &&
    x.p >= 0 &&
    x.p <= 1 &&
    Number.isSafeInteger(x.observedAt) &&
    Number.isSafeInteger(x.receivedAt) &&
    x.observedAt <= x.receivedAt &&
    x.receivedAt <= at &&
    at - x.observedAt <= proposal.maximumAgeMs
  );
}

function intervals(rows: Scored[]) {
  const keys = rows.map((r) => r.week);
  const weeks = new Set(keys).size;
  const clvWeeks = new Set(rows.filter((r) => r.clv !== null).map((r) => r.week)).size;
  const ci =
    weeks < 30
      ? []
      : clusterBootstrapStatsCi(
          keys,
          (idx) => {
            const specialist = idx.map((i) => rows[i].specialist);
            const blend = idx.map((i) => rows[i].blend);
            const market = idx.map((i) => rows[i].market);
            const values = idx.map((i) => rows[i].clv).filter((v): v is number => v !== null);
            return [
              brier(blend),
              logLoss(blend),
              expectedCalibrationError(blend),
              brier(market),
              logLoss(market),
              expectedCalibrationError(market),
              (logLoss(market) ?? 0) - (logLoss(blend) ?? 0),
              values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
              (logLoss(market) ?? 0) - (logLoss(specialist) ?? 0),
              (logLoss(specialist) ?? 0) - (logLoss(blend) ?? 0),
            ];
          },
          proposal.uncertainty,
        );
  return {
    weeks,
    clvWeeks,
    blend: { brier: ci[0] ?? null, logLoss: ci[1] ?? null, ece: ci[2] ?? null },
    market: { brier: ci[3] ?? null, logLoss: ci[4] ?? null, ece: ci[5] ?? null },
    specialistGain: ci[8] ?? null,
    blendVsSpecialist: ci[9] ?? null,
    logLossGain: ci[6] ?? null,
    clvBps: clvWeeks < 30 ? null : (ci[7] ?? null),
  };
}

function execution(row: Observation | undefined, at: number) {
  const q = row?.quote;
  if (!row || !q) return { state: "missing" } as const;
  if (
    !q.source.trim() ||
    q.eventId !== row.eventId ||
    q.side !== row.side ||
    q.ruleHash !== row.ruleHash
  )
    return { state: "unmatched" } as const;
  const fill = liquidity(q, moneyline(row.league), at, proposal.maximumAgeMs, proposal.size);
  if (fill.state !== "full" || fill.averageBeforeFees === null)
    return { state: fill.state } as const;
  if (
    q.feeKnownAt === null ||
    !Number.isSafeInteger(q.feeKnownAt) ||
    q.feeKnownAt > at ||
    q.feePerContract === null ||
    !Number.isFinite(q.feePerContract) ||
    q.feePerContract < 0
  )
    return { state: "unknown cost" } as const;
  return {
    state: "priced",
    source: q.source,
    contractId: q.contractId,
    venueTs: q.venueTs,
    receivedAt: q.receivedAt,
    feeKnownAt: q.feeKnownAt,
    fee: q.feePerContract,
    displayed: fill.displayed,
    filled: fill.filled,
    average: fill.averageBeforeFees,
    allIn: fill.averageBeforeFees + q.feePerContract,
  } as const;
}

// Pure research calculation. One frozen version and source set per run.
// Schedule drives every denominator, even when observations are absent.
export function horizonReport(
  schedule: Scheduled[],
  observations: Observation[],
  window: ProspectiveWindow,
) {
  for (const game of schedule) refuseTrialInputs(game.result?.source);
  checkWindow(window, schedule);
  const { reportAt } = window;
  const events = new Map(schedule.map((g) => [JSON.stringify([g.league, g.eventId]), g]));
  if (events.size !== schedule.length) throw new Error("Duplicate game");
  const index = new Map<string, Observation>();
  const key = (g: Scheduled | Observation, h: number, side: number) =>
    JSON.stringify([g.league, g.eventId, h, side]);
  const sources = new Set<string>();
  const models = new Set<string>();
  for (const raw of observations) {
    refuseTrialInputs(
      raw.consensus?.source,
      raw.candidate?.source,
      raw.close?.source,
      raw.quote?.source,
    );
    const row = windowObservation(raw, window);
    const id = key(row, row.horizon, row.side);
    const market = moneyline(row.league);
    if (
      !events.has(JSON.stringify([row.league, row.eventId])) ||
      !proposal.hoursBefore.some((h) => h === row.horizon) ||
      !Number.isInteger(row.side) ||
      !market.sides[row.side] ||
      market.ruleHash !== row.ruleHash ||
      index.has(id)
    )
      throw new Error("Unmatched or duplicate observation");
    index.set(id, row);
    if (row.consensus) sources.add(row.consensus.source);
    if (row.candidate) models.add(row.candidate.source);
  }
  if (sources.size > 1 || models.size > 1) throw new Error("Mixed consensus or candidate versions");
  const groups = new Map<
    string,
    {
      league: string;
      horizon: number;
      contract: string;
      side: string;
      rows: Scored[];
      audit: {
        eventId: string;
        decision: number;
        status: string;
        clvBps: number | null;
        closeAt: number | null;
        execution: ReturnType<typeof execution>;
      }[];
    }
  >();
  for (const game of [...schedule].sort((a, b) => key(a, 0, 0).localeCompare(key(b, 0, 0)))) {
    const market = moneyline(game.league);
    if (!game.eventId.trim() || !Number.isSafeInteger(game.kickoff) || game.kickoff > reportAt)
      throw new Error("Invalid schedule or future game");
    const result = game.result;
    const outcome =
      result &&
      Number.isSafeInteger(result.availableAt) &&
      result.availableAt >= window.startsAt &&
      result.availableAt < window.endsAt &&
      result.source.trim() &&
      result.providerEventId === game.eventId
        ? label(market, result, game.kickoff, reportAt)
        : "wait";
    for (const horizon of proposal.hoursBefore)
      for (const [side, name] of market.sides.entries()) {
        const groupId = JSON.stringify([game.league, horizon, side]);
        const group = groups.get(groupId) ?? {
          league: game.league,
          horizon,
          contract: market.market,
          side: name,
          rows: [],
          audit: [],
        };
        groups.set(groupId, group);
        const at = game.kickoff - horizon * 3600000;
        const row = index.get(key(game, horizon, side));
        const audit: (typeof group.audit)[number] = {
          eventId: game.eventId,
          decision: at,
          status: "missing",
          clvBps: null,
          closeAt: null,
          execution: execution(row, at),
        };
        group.audit.push(audit);
        if (!row) continue;
        const { candidate, consensus, close } = row;
        if (!valid(candidate, at) || !valid(consensus, at)) {
          audit.status = "invalid decision";
          continue;
        }
        if (typeof outcome !== "number") {
          audit.status = outcome;
          continue;
        }
        const p = (candidate.p + consensus.p) / 2;
        const y = outcome === side ? 1 : 0;
        const clv =
          valid(close, game.kickoff - 1) &&
          close.source === consensus.source &&
          close.observedAt > at &&
          p !== consensus.p
            ? Math.sign(p - consensus.p) * (close.p - consensus.p) * 10000
            : null;
        audit.clvBps = clv;
        audit.closeAt = clv !== null && close ? close.receivedAt : null;
        audit.status = clv === null ? "scored without CLV" : "scored";
        // Monday UTC week, with season/year boundaries kept in the absolute index.
        group.rows.push({
          week: String(Math.floor((game.kickoff + 3 * 86400000) / 604800000)),
          specialist: { p: candidate.p, y },
          blend: { p, y },
          market: { p: consensus.p, y },
          clv,
        });
      }
  }
  return [...groups.values()].map(({ rows, audit, ...cell }) => {
    const clv = rows.map((r) => r.clv).filter((v): v is number => v !== null);
    const specialist = calibration(rows.map((r) => r.specialist));
    const blend = calibration(rows.map((r) => r.blend)),
      market = calibration(rows.map((r) => r.market));
    return {
      ...cell,
      ruleHash: moneyline(cell.league).ruleHash,
      version: [...models][0] ?? null,
      consensusSource: [...sources][0] ?? null,
      reportAt,
      window: { ...window },
      jointCount: audit.filter((a) => a.clvBps !== null && a.execution.state === "priced").length,
      expected: audit.length,
      scored: rows.length,
      coverage: rows.length / audit.length,
      priced: audit.filter((a) => a.execution.state === "priced").length,
      specialist,
      specialistGain:
        market.logLoss.value === null || specialist.logLoss.value === null
          ? null
          : market.logLoss.value - specialist.logLoss.value,
      blendVsSpecialist:
        specialist.logLoss.value === null || blend.logLoss.value === null
          ? null
          : specialist.logLoss.value - blend.logLoss.value,
      blend,
      market,
      logLossGain:
        market.logLoss.value === null || blend.logLoss.value === null
          ? null
          : market.logLoss.value - blend.logLoss.value,
      clvCount: clv.length,
      clvBps: clv.length ? clv.reduce((a, b) => a + b, 0) / clv.length : null,
      intervals: intervals(rows),
      audit,
    };
  });
}

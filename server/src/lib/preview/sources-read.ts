/**
 * Task 028 — every source module read for one proposed trade at the
 * preview's moment, into the source snapshot: Task 020's detailed
 * assessment (the call, the recommended size, liquidity, robustness,
 * pending information, the payout probability), Task 012's executable
 * price at the chosen size and the book snapshot's id, Task 013's spec and
 * plain summary, Task 016's costs, Task 018's numbers at the chosen size,
 * Task 021's thesis, Task 024's check_exposure, Task 026's risk status,
 * and Task 027's pre-trade checks for the order. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { completeness } from "../contract-spec/completeness.ts";
import { getSpec } from "../contract-spec/store.ts";
import { summarize } from "../contract-spec/summary.ts";
import { estimateCostsAt } from "../costs/estimate-read.ts";
import { exposureToolsAt } from "../exposure/fit-read.ts";
import { portfolioStateAt } from "../ledger/state-read.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { atSize } from "../sizing/at-size.ts";
import { opportunityOf } from "../sizing/opportunity.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { latestThesis } from "../thesis/record.ts";
import { assessDetailed } from "../trade-quality/assess-read.ts";
import { getExecutablePrice } from "../venue-data/read-executable.ts";
import { latestBook, latestStatuses } from "../venue-data/read-rows.ts";
import type { SourceSnapshot } from "./sources.ts";
import { costsPart, exposurePart, riskPart } from "./sources-parts.ts";
import { callPart, preTradeFor, risksPart } from "./sources-more.ts";
import type { PreviewInput } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param i the proposed trade (size and limit price may be left to their defaults)
 * @param now the preview's moment, unix ms
 * @param settingsVersion the preview settings version in force
 * @returns the snapshot and the inputs with their defaults filled in
 * @throws when the contract or its game is unknown
 */
export async function readSources(db: DB, i: PreviewInput, now: number, settingsVersion: number) {
  const pf = await portfolioStateAt(db, "paper", now);
  const risk = await riskStatusAt(db, "paper", now, now).catch(() => null);
  const d = await assessDetailed(db, i.contractId, "yes", now, {
    // no portfolio to size against means no size, never an empty portfolio's
    portfolio: pf.ok ? pf.state : paperPortfolio(0),
    ...(risk ? { responses: risk.responses } : {}),
  });
  if (!d) throw new Error(`unknown contract or game: ${i.contractId}`);
  const o = opportunityOf(d.inputs);
  const recommended = d.facts.size.contracts;
  const size = i.size ?? recommended;
  const spec = await getSpec(db, i.contractId, now);
  const pay = spec?.spec.settlement.payoutPerContractUsd;
  const payout = pay?.status === "known" ? pay.value : null;
  const exec = size > 0 ? await getExecutablePrice(db, i.contractId, "buy", size, now) : null;
  const walk = exec?.result ?? exec?.lastKnown ?? null;
  const book = await latestBook(db, i.contractId, new Date(now));
  const limitPrice = i.kind === "limit" ? (i.limitPrice ?? walk?.worstPrice ?? null) : null;
  const crossing =
    i.kind === "market" ||
    (limitPrice !== null && limitPrice >= (walk?.fills[0]?.price ?? Infinity));
  const costs =
    size > 0
      ? await estimateCostsAt(
          db,
          i.contractId,
          "yes",
          size,
          now,
          crossing ? "taker" : "maker",
        ).catch(() => null)
      : null;
  const tools = await exposureToolsAt(
    db,
    [o.gameId, ...(pf.ok ? pf.state.positions().map((p) => p.gameId) : [])],
    now,
  );
  const check = tools && pf.ok && size > 0 ? tools.checkAt(o, pf.state, size) : null;
  const pre = await preTradeFor(db, i, size, limitPrice, o.venue, now, risk);
  const thesis = await latestThesis(db, i.contractId, "yes");
  const a = d.assessment;
  const f = d.facts;
  const sum = spec ? summarize(spec.spec) : { nonStandard: [], lines: [] };
  const snapshot: SourceSnapshot = {
    asOf: now,
    ids: {
      bookSnapshotId: book?.id ?? null,
      bookReceivedAt: exec?.bookReceivedAt ?? null,
      specVersion: spec?.version ?? null,
      callRulesVersion: a.rulesVersion,
      thesisId: thesis?.id ?? null,
      feeScheduleVersion: costs?.available ? costs.schedule.version : null,
      riskPolicyVersion: risk?.policyVersion ?? null,
      correlationModel: check?.correlationModel ?? null,
      previewSettingsVersion: settingsVersion,
    },
    contract: {
      venue: o.venue,
      title: spec ? `${spec.spec.identity.marketKind} market` : i.contractId,
      outcomeLabel: spec?.spec.identity.outcomeLabel ?? i.contractId,
      kickoffMs: f.kickoffMs,
      status: (await latestStatuses(db, [i.contractId], new Date(now))).at(0)?.status ?? null,
      summary: sum.lines.filter((l) => !sum.nonStandard.includes(l)),
      nonStandard: sum.nonStandard,
      specComplete: spec ? completeness(spec.spec).complete : false,
      payoutPerContractUsd: payout,
    },
    call: callPart(a),
    thesis: thesis ? { id: thesis.id, state: `version ${String(thesis.version)}` } : null,
    executable: {
      averagePrice: walk?.averagePrice ?? null,
      worstPrice: walk?.worstPrice ?? null,
      mid: walk?.mid ?? null,
      filledContracts: walk?.filledContracts ?? null,
      unfilledContracts: walk?.unfilledContracts ?? null,
      complete: walk?.complete ?? false,
      stale: exec?.stale ?? true,
      staleReasons: exec?.staleReasons ?? ["no executable price"],
      liquidityLabel: f.liquidity.label,
      liquidityReasons: f.liquidity.reasons,
    },
    consensus: { payoutProbability: f.gap.payoutProbability, marketMid: f.gap.marketMid },
    size: {
      chosen: size,
      recommended,
      recommendedReason: f.size.reason,
      bindingLimit: f.size.bindingLimit,
      conservativeCapacity: o.conservativeCapacity,
      minOrder: f.size.minOrder,
    },
    atSize: payout === null ? null : atSize(o, size, payout, recommended),
    costs: costsPart(costs),
    risks: risksPart(f),
    exposure: exposurePart(check, o.gameId, o.teamKey),
    riskStatus: riskPart(risk),
    preTrade: { reasons: pre.reasons, warnings: pre.warnings },
    venues: {
      previewed: o.venue,
      note: "Polymarket is the only approved venue (D-164): one venue is previewed, and there is no cheaper venue to compare.",
    },
  };
  return { snapshot, size, limitPrice };
}

/**
 * R2 — holdings and contracts from stored data: what an account type
 * holds and is worth (the ledger, as exposure reads it), and what one
 * contract is, costs and pays (Tasks 012, 013, 016 and 017, as sizing
 * reads them). A caller names contracts and sizes; nothing else about
 * them is taken from it.
 *
 * One account type per read, so paper and live cannot meet. A holding
 * whose payout rule is not usable (no spec, overtime excluded, not a
 * winner contract) is given an outcome its event does not have, so it is
 * carried at a total loss. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { costEstimatorAt } from "../costs/estimate-read.ts";
import { costModelFromDb } from "../costs/store.ts";
import { readEvInputs } from "../ev/ev-inputs-read.ts";
import { contractBought } from "../ev/ev-read-parts.ts";
import { exposureInputs } from "../exposure/positions-read.ts";
import { getPositions } from "../ledger/read.ts";
import type { AccountType } from "../ledger/types.ts";
import type { PayoutRule } from "../scenarios/position-payout.ts";
import { opportunityOf } from "../sizing/opportunity.ts";
import { hasFinalScore, storedSignalLoader } from "./forecast-read.ts";
import { tiePayoutOf } from "./payout-rule.ts";
import { quoteAt } from "./quote.ts";
import type { CandidateRequest } from "./request-types.ts";
import type { IntelPosition } from "./types.ts";

/** An outcome no event has: the position is then carried at a total loss. */
export const NO_RULE = "no usable payout rule";

/** One contract a caller names: the YES contract, and the side to buy. */
export interface ContractRef {
  contractId: string;
  /** yes, or no (the other outcome token of the market). */
  side: "yes" | "no";
}
export type Read<T> = { ok: true; value: T } | { ok: false; reason: string };

export interface StoredPortfolio {
  capitalUsd: number;
  availableUsd: number;
  positions: IntelPosition[];
}

/** The side of its game a contract pays on and what a tie pays, or null when its rule is not usable. */
function sideOf(rule: PayoutRule | null | undefined, gameId: string) {
  const id = rule?.spec.identity;
  const tie = rule ? tiePayoutOf(rule) : null;
  if (!id || tie === null || id.canonicalGameId !== gameId || id.outcome?.kind !== "winner")
    return null;
  const teamKey = id.outcome.teamKey;
  const outcome = teamKey === id.homeTeamKey ? "home" : teamKey === id.awayTeamKey ? "away" : null;
  return outcome === null ? null : { outcome, teamKey, payoutBy: { tie } };
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 */
export async function storedPortfolioAt(
  db: DB,
  type: AccountType,
  asOf: number,
): Promise<Read<StoredPortfolio>> {
  const i = await exposureInputs(db, type, asOf);
  if (i.unconverted.length > 0)
    return { ok: false, reason: `no dollar rate for ${i.unconverted.join(", ")}` };
  const broken = (await getPositions(db, type, asOf)).positions.find((p) => p.inconsistent);
  if (broken)
    return {
      ok: false,
      reason: `the ledger's position ${broken.accountId}:${broken.contractId} is inconsistent`,
    };
  return {
    ok: true,
    value: {
      capitalUsd: i.capital.equity,
      availableUsd: i.capital.available,
      positions: i.positions.map((p) => {
        const s = sideOf(i.rules.get(p.contractId), p.gameId);
        return {
          id: `${p.accountId}:${p.contractId}`,
          accountType: type,
          accountId: p.accountId,
          venue: p.venue,
          contractId: p.contractId,
          eventId: p.gameId,
          outcome: s?.outcome ?? NO_RULE,
          side: "yes",
          teamKey: p.teamKey,
          contracts: p.contracts,
          costUsd: p.cost,
          // what this position adds to the equity above; an archived one adds nothing to it
          valueUsd: p.pending ? p.cost : (p.exitValue ?? p.cost),
          ...(i.archived.has(p.accountId) ? { archived: true } : {}),
          ...(s ? { payoutBy: s.payoutBy } : {}),
          openedAt: p.openedAt,
        };
      }),
    },
  };
}

/** What is stored about one contract at as_of, or why it cannot be used. */
async function contractAt(db: DB, c: ContractRef, asOf: number) {
  const bought = await contractBought(db, c.contractId, c.side);
  const i = await readEvInputs(
    db,
    c.contractId,
    c.side,
    1,
    asOf,
    await costModelFromDb(db),
    storedSignalLoader(db),
  );
  if (!bought || !i)
    return { ok: false as const, reason: "unknown contract, or not mapped to a game" };
  if (!i.spec?.spec) return { ok: false as const, reason: "no contract spec in force" };
  if (i.status !== "open")
    return { ok: false as const, reason: `the market is ${i.status ?? "of unknown status"}` };
  if (await hasFinalScore(db, i.game.gameId))
    return { ok: false as const, reason: "its game has a final score" };
  const rule: PayoutRule = { spec: i.spec.spec, seasonType: i.game.seasonType };
  const side = sideOf(rule, i.game.gameId);
  if (!side)
    return { ok: false as const, reason: "its stored payout rule is not usable for this game" };
  return {
    ok: true as const,
    inputs: i,
    rule,
    /** The contract the side buys: a NO is held as a YES of the other outcome token. */
    held: {
      venue: bought.venue as string,
      contractId: bought.bought,
      eventId: i.game.gameId,
      side: "yes" as const,
      ...side,
    },
    costs: await costEstimatorAt(db, c.contractId, c.side, asOf),
  };
}

/** The id a caller's candidate is reported under. */
export const refId = (c: ContractRef): string => `${c.contractId}:${c.side}`;

/**
 * A contract as the optimizer's candidate: its limits, liquidity and costs as stored at as_of.
 * @param db the Drizzle client
 * @param c the contract and the side to buy
 * @param asOf unix ms
 */
export async function storedCandidateAt(
  db: DB,
  c: ContractRef,
  asOf: number,
): Promise<Read<CandidateRequest>> {
  const x = await contractAt(db, c, asOf);
  if (!x.ok) return x;
  const o = opportunityOf(x.inputs);
  const late = x.rule.spec.settlement.lateAfterHours;
  return {
    ok: true,
    value: {
      id: refId(c),
      ...x.held,
      rule: x.rule,
      minContracts: Math.ceil(o.minOrder),
      venueMaxContracts: o.maxOrder,
      venuePositionLimit: o.positionLimit,
      liquidityLabel: o.liquidityLabel,
      capacityContracts: o.conservativeCapacity,
      settlesAt: late.status === "known" ? x.inputs.game.kickoffMs + late.value * 3_600_000 : null,
      costs: x.costs,
    },
  };
}

/**
 * A proposed purchase as a position, at what the costs module says it costs at as_of.
 * @param db the Drizzle client
 * @param type paper or live
 * @param c the contract, the side to buy and the number of contracts
 * @param asOf unix ms
 */
export async function storedAdditionAt(
  db: DB,
  type: AccountType,
  c: ContractRef & { contracts: number },
  asOf: number,
): Promise<Read<IntelPosition>> {
  const x = await contractAt(db, c, asOf);
  if (!x.ok) return x;
  const k = x.costs(c.contracts);
  const q = quoteAt(x.costs, c.contracts);
  if (!q)
    return {
      ok: false,
      reason: k.available ? "the stored book cannot fill that size" : k.reason,
    };
  return {
    ok: true,
    value: {
      id: `proposed:${x.held.contractId}`,
      accountType: type,
      accountId: "proposed",
      ...x.held,
      contracts: c.contracts,
      // the cash that leaves, not rounded: the other holdings' costs are not either
      costUsd: q.price * c.contracts,
      openedAt: asOf,
    },
  };
}

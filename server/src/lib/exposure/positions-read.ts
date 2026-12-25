/**
 * Task 024 — the open positions of one account type as exposure sees
 * them, from stored data: the ledger's positions and marks (Task 022),
 * each contract's game, team and type (Tasks 012 and 013), what settles
 * it and what a tie pays (the Task 013 spec), the call and signal of the
 * trade that opened it (Task 020) and its thesis (Task 021), and each
 * held contract's payout rules (its spec and season type), by which the
 * risk simulation values it (Task 029 fix F4-1).
 *
 * Task 009's factor attributions are not stored with a trade, so every
 * position's factors are null and exposure by factor shows it as
 * unattributed. A position whose currency has no dollar rate is listed
 * and counted in its own currency. An account replaced by a reset gives no
 * capital; what it still holds is listed and counts against the limits
 * (`ledger/archived.ts`). Read-only.
 */

import { inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { venueContracts } from "../../db/schema/venue-data-contracts.ts";
import { predictedPayout } from "../contract-spec/settlement-predict.ts";
import { getSpec } from "../contract-spec/store.ts";
import { marksAt } from "../ledger/mark-read.ts";
import { markKey, riskValue } from "../ledger/mark.ts";
import { getBalances, getPositions } from "../ledger/read.ts";
import type { AccountType } from "../ledger/types.ts";
import { getConsensus } from "../odds/read.ts";
import { callsOf } from "../pnl/inputs-read.ts";
import type { PayoutRule } from "../scenarios/position-payout.ts";
import type { Capital } from "./allocation.ts";
import { CORRELATION_MODEL_LEAGUE, type GameMeta } from "./correlation-model.ts";
import type { ExposurePosition } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 */
export async function exposureInputs(db: DB, type: AccountType, asOf: number) {
  const balances = await getBalances(db, type, asOf);
  const all = await getPositions(db, type, asOf);
  const open = all.positions.filter((p) => p.quantity > 0);
  const marks = await marksAt(
    db,
    open.filter((p) => p.status === "open"),
    asOf,
  );
  const ids = [...new Set(open.map((p) => p.contractId))];
  const gameIds = [...new Set(open.map((p) => p.gameId).filter((g) => g !== "unmapped"))];
  const games = gameIds.length
    ? await db.select().from(canonicalGames).where(inArray(canonicalGames.gameId, gameIds))
    : [];
  const kinds = ids.length
    ? await db.select().from(venueContracts).where(inArray(venueContracts.contractId, ids))
    : [];
  const calls = await callsOf(db, [...new Set(open.flatMap((p) => p.links?.callId ?? []))]);
  const rate = new Map(balances.accounts.map((b) => [b.accountId, b.usdRate?.usd ?? null]));
  const meta = new Map<string, GameMeta>();
  const pHome = new Map<string, number>();
  for (const g of games) {
    meta.set(g.gameId, {
      gameId: g.gameId,
      home: g.homeTeamKey,
      away: g.awayTeamKey,
      week: `${String(g.season)} week ${String(g.week)}`,
      league: CORRELATION_MODEL_LEAGUE,
    });
    const c = await getConsensus(db, g.gameId, new Date(asOf));
    const p = c ? Number(c.homeProb) : NaN;
    if (p > 0 && p < 1) pHome.set(g.gameId, p);
  }
  const positions: ExposurePosition[] = [];
  // Task 029 fix F4-1: each held contract's spec and season type, for its payout probability
  const rules = new Map<string, PayoutRule>();
  for (const p of open) {
    const game = games.find((g) => g.gameId === p.gameId);
    const spec = await getSpec(db, p.contractId, asOf);
    if (spec && game)
      rules.set(p.contractId, {
        spec: spec.spec,
        seasonType: game.seasonType === "POST" ? "POST" : "REG",
      });
    const tie = spec
      ? predictedPayout(spec.spec, { status: "final", homeScore: 0, awayScore: 0, overtime: true })
          .payout
      : null;
    const source = spec?.spec.settlement.mechanism;
    const call = p.links?.callId === undefined ? undefined : calls.get(p.links.callId);
    const usd = rate.get(p.accountId) ?? 1;
    const value = riskValue(
      marks.get(markKey(p.accountId, p.contractId)) ?? {
        contractId: p.contractId,
        quantity: p.quantity,
        asOf,
        basis: "live market",
        stale: true,
        staleReasons: [],
        current: null,
        lastGood: null,
      },
    );
    const paysOnHome = game ? p.teamKey === game.homeTeamKey : true;
    positions.push({
      accountId: p.accountId,
      venue: p.venue,
      contractId: p.contractId,
      gameId: p.gameId,
      teamKey: p.teamKey,
      opponentKey: game ? (paysOnHome ? game.awayTeamKey : game.homeTeamKey) : "unknown",
      paysOnHome,
      week: meta.get(p.gameId)?.week ?? "unmapped",
      kickoffMs: game?.kickoffAt.getTime() ?? null,
      contractType: kinds.find((k) => k.contractId === p.contractId)?.marketKind ?? "unknown",
      callType: call?.call ?? "none",
      signal: call?.signal ?? "none",
      thesis: p.links?.thesisId === undefined ? "none" : `thesis ${String(p.links.thesisId)}`,
      settlementSource: source?.status === "known" ? source.value : "unknown",
      factors: null,
      contracts: p.quantity,
      cost: p.costBasis * usd,
      exitValue: p.status === "open" && value.value !== null ? value.value * usd : null,
      stale: p.status === "open" && value.stale,
      pending: p.status === "pending settlement",
      tiePayout: typeof tie === "number" ? tie : 0,
      voidRefund: p.averageCost ?? 0,
      openedAt: p.openedAt ?? asOf,
    });
  }
  const active = balances.accounts.filter((b) => !b.archived);
  const archived = new Set(balances.accounts.filter((b) => b.archived).map((b) => b.accountId));
  const cash = active.reduce((a, b) => a + b.cash * (b.usdRate?.usd ?? 1), 0);
  const capital: Capital = {
    cash,
    available: active.reduce((a, b) => a + b.available * (b.usdRate?.usd ?? 1), 0),
    archivedAtCost: positions
      .filter((p) => archived.has(p.accountId))
      .reduce((a, p) => a + p.cost, 0),
    equity:
      cash +
      positions
        .filter((p) => !archived.has(p.accountId))
        .reduce((a, p) => a + (p.pending ? p.cost : (p.exitValue ?? p.cost)), 0),
  };
  return {
    accounts: balances.accounts.length,
    positions,
    capital,
    /** The accounts a reset archived: their positions are risk, and no part of `capital.equity`. */
    archived,
    games: meta,
    /** Each game's two-way P(home | decided): only ever turned into payout regions. */
    pHome,
    rules,
    /** Accounts counted in their own currency because it has no dollar rate. */
    unconverted: balances.accounts.filter((b) => b.usdRate === null).map((b) => b.accountId),
  };
}

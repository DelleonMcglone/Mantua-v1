/**
 * AGENT-05 — in-memory stand-ins for the deterministic services a
 * workflow uses, over a made-up snapshot. Every team, price and finding
 * is synthetic. Answers are a pure function of the snapshot, the input
 * and the calls made before (a preview must exist before its order, an
 * order before it is monitored), so a second instance replayed with the
 * same calls gives the same answers.
 */

import type { WorkflowServices } from "./workflow.ts";

export interface SyntheticSnapshot {
  asOf: string;
  game: { gameId: string; home: string; away: string };
  contractId: string;
  /** Prices as probabilities, by venue. */
  venues: { venue: string; bid: number; ask: number }[];
  findings: { text: string; confidence: number }[];
  account: {
    accountId: string;
    cashUsd: number;
    positions: { contractId: string; contracts: number }[];
  };
  feePerContractUsd: number;
}

export const SNAPSHOT: SyntheticSnapshot = {
  asOf: "2026-01-04T18:00:00Z",
  game: { gameId: "SYN_GAME_1", home: "Harbor Owls", away: "Canyon Foxes" },
  contractId: "syn-contract-owls",
  venues: [
    { venue: "venue-a", bid: 0.56, ask: 0.58 },
    { venue: "venue-b", bid: 0.55, ask: 0.61 },
  ],
  findings: [
    { text: "Synthetic finding: the Harbor Owls starter is listed as available.", confidence: 0.8 },
  ],
  account: {
    accountId: "paper-1",
    cashUsd: 250,
    positions: [{ contractId: "syn-contract-other", contracts: 20 }],
  },
  feePerContractUsd: 0.01,
};

const cents = (usd: number) => Math.round(usd * 100) / 100;

/** @returns a fresh instance of the fake services over the snapshot */
export function fakeServices(snapshot: SyntheticSnapshot = SNAPSHOT): WorkflowServices {
  const previews = new Map<
    string,
    { contractId: string; contracts: number; price: number; costUsd: number }
  >();
  const orders = new Map<string, { previewId: string }>();
  const best = () => {
    const sorted = [...snapshot.venues].sort((a, b) => a.ask - b.ask);
    const first = sorted.at(0);
    if (!first) throw new Error("no venue in the snapshot");
    return first;
  };
  const game = (gameId: string) => {
    if (gameId !== snapshot.game.gameId) throw new Error(`no data for game ${gameId}`);
    return snapshot.game;
  };
  return {
    research: ({ gameId }) =>
      Promise.resolve().then(() => ({
        gameId: game(gameId).gameId,
        asOf: snapshot.asOf,
        teams: [snapshot.game.home, snapshot.game.away],
        findings: snapshot.findings,
      })),
    compare: ({ gameId }) =>
      Promise.resolve().then(() => ({
        gameId: game(gameId).gameId,
        contractId: snapshot.contractId,
        venues: snapshot.venues,
        bestAsk: best().ask,
        bestVenue: best().venue,
      })),
    portfolio: ({ accountId }) =>
      Promise.resolve().then(() => {
        if (accountId !== snapshot.account.accountId) throw new Error(`no account ${accountId}`);
        return {
          account: "paper",
          cashUsd: snapshot.account.cashUsd,
          positions: snapshot.account.positions,
          openPositions: snapshot.account.positions.length,
        };
      }),
    paperPreview: ({ contractId, contracts }) =>
      Promise.resolve().then(() => {
        if (contractId !== snapshot.contractId)
          throw new Error(`no data for contract ${contractId}`);
        const price = best().ask;
        const costUsd = cents(contracts * (price + snapshot.feePerContractUsd));
        if (costUsd > snapshot.account.cashUsd) throw new Error("not enough paper cash");
        const previewId = `pv-${contractId}-${String(contracts)}`;
        previews.set(previewId, { contractId, contracts, price, costUsd });
        return {
          account: "paper",
          previewId,
          contractId,
          contracts,
          price,
          feesUsd: cents(contracts * snapshot.feePerContractUsd),
          costUsd,
          maxLossUsd: costUsd,
        };
      }),
    paperOrder: ({ previewId }) =>
      Promise.resolve().then(() => {
        const preview = previews.get(previewId);
        if (!preview) throw new Error(`no preview ${previewId}: preview the order first`);
        const orderId = `po-${previewId}`;
        orders.set(orderId, { previewId });
        return {
          account: "paper",
          orderId,
          previewId,
          status: "filled",
          filledContracts: preview.contracts,
          fillPrice: preview.price,
          costUsd: preview.costUsd,
        };
      }),
    monitor: ({ orderId }) =>
      Promise.resolve().then(() => {
        const order = orders.get(orderId);
        const preview = order ? previews.get(order.previewId) : undefined;
        if (!order || !preview) throw new Error(`no paper order ${orderId}`);
        const mark = best().bid;
        return {
          account: "paper",
          orderId,
          status: "filled",
          contracts: preview.contracts,
          markPrice: mark,
          unrealizedUsd: cents(preview.contracts * (mark - preview.price)),
        };
      }),
  };
}

/**
 * Task 025 — closing line value and the market move after entry. Neither
 * is part of the attribution sum.
 *
 *   CLV          the closing price − the entry price, per contract, for
 *                the side held: positive means the market moved toward
 *                the trade. Against the venue's last mid before kickoff,
 *                and against the closing consensus (Task 001) turned into
 *                the held contract's payout probability (Task 013: its
 *                side, tie, overtime and void rules). Corrected 2026-11-23
 *                (Task 029 finding F4-3): it was the raw consensus P(home)
 *                for the team.
 *   market move  the mid now (or at kickoff, once the game has started)
 *                − the mid at the decision, for open and closed positions.
 *
 * The entry price is the Task 020 call's average fill price. With no
 * closing price CLV is unavailable and says so. Pure.
 */

import type { Trade } from "./types.ts";

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/** @param t one trade @returns CLV against the venue and the consensus, each null when unavailable, with the reason */
export function clvOf(t: Trade) {
  const entry = t.entry?.averagePrice ?? null;
  const why =
    entry === null
      ? "no entry price: no linked call"
      : t.closingPrice === null
        ? "no closing price on this contract"
        : null;
  return {
    entry,
    venue: entry !== null && t.closingPrice !== null ? r4(t.closingPrice - entry) : null,
    consensus:
      entry !== null && t.closingConsensus !== null ? r4(t.closingConsensus - entry) : null,
    unavailable: why,
  };
}

/**
 * @param decisionMid the mid at the decision
 * @param laterMid the mid now, or the last before kickoff once the game has started
 * @returns the move per contract, or null when either mid is missing
 */
export const marketMove = (decisionMid: number | null, laterMid: number | null): number | null =>
  decisionMid === null || laterMid === null ? null : r4(laterMid - decisionMid);

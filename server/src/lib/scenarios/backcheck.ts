/**
 * Task 019 — the historical back-check of information scenarios: for past
 * games where a quarterback or key player was questionable, the shift in
 * P(home) the scenario predicted (in log-odds) against the shift the
 * market consensus (Task 001) actually made once the status was known.
 * Out of sample; the vault is never used.
 *
 * A case needs three things: a stored report status with its time, the
 * consensus before and after, and an information model to make the
 * prediction. Pure: the cases are supplied.
 */

export interface BackCheckCase {
  gameId: string;
  player: string;
  /** What the scenario predicted, log-odds of P(home). */
  predictedShift: number;
  /** What the consensus did once the status was known, log-odds of P(home). */
  marketShift: number;
}

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/**
 * @param cases the back-check cases
 * @param whyNone the reason there are no cases, when there are none
 * @returns the error of the predicted shift against the market's
 */
export function backCheck(cases: readonly BackCheckCase[], whyNone = "no case") {
  if (cases.length === 0)
    return { n: 0, meanError: null, meanAbsError: null, sameDirection: null, note: whyNone };
  const errs = cases.map((c) => c.predictedShift - c.marketShift);
  return {
    n: cases.length,
    /** Predicted minus market: positive means the scenario moves the probability further toward the home team than the market did. */
    meanError: r4(errs.reduce((a, e) => a + e, 0) / errs.length),
    meanAbsError: r4(errs.reduce((a, e) => a + Math.abs(e), 0) / errs.length),
    sameDirection: r4(
      cases.filter((c) => Math.sign(c.predictedShift) === Math.sign(c.marketShift)).length /
        cases.length,
    ),
    note: null,
  };
}

/** Why the back-check has no cases today. */
export const NO_CASES_TODAY =
  "no information model is wired (the market consensus prices player status itself, and Task 004's quarterback models run offline and are not approved), so no information scenario makes a prediction to check";

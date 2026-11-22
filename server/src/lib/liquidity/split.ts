/**
 * Task 017 — the cross-venue split, a read-only simulation: for equivalent
 * contracts (Task 013), how splitting one order across venues would change
 * the average all-in price and the capacity. Each leg's all-in price per
 * contract (fill price plus that venue's fees and other costs) comes from
 * Task 016 through `allInAt`. A leg is zero or at least the venue's
 * minimum order. No order is placed, here or anywhere. Pure.
 */

export interface SplitVenue {
  venue: string;
  minOrder: number;
  /** Task 016's all-in price per contract at a size on this venue; null when it does not fill. */
  allInAt: (size: number) => number | null;
  /** The venue's conservative EV capacity. */
  capacity: number;
}

const r5 = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;

/**
 * @param venues the venues of one equivalence class
 * @param size the whole order, contracts
 * @param steps how finely the split is searched (two venues)
 */
export function splitSimulation(venues: readonly SplitVenue[], size: number, steps = 20) {
  const single = venues.map((v) => ({
    venue: v.venue,
    allIn: size >= v.minOrder ? v.allInAt(size) : null,
  }));
  const bestSingle =
    single
      .filter((s): s is { venue: string; allIn: number } => s.allIn !== null)
      .sort((a, b) => a.allIn - b.allIn)
      .at(0) ?? null;
  const combinedCapacity = venues.reduce((a, v) => a + v.capacity, 0);
  const a = venues.at(0);
  const b = venues.at(1);
  if (!a || !b || venues.length !== 2)
    return {
      single,
      best: bestSingle
        ? { legs: [{ venue: bestSingle.venue, size }], allIn: bestSingle.allIn }
        : null,
      improvementPerContract: 0,
      combinedCapacity,
      note:
        venues.length < 2
          ? "one venue: nothing to split across"
          : "the split search covers two venues; more are compared one at a time",
    };
  let best = bestSingle
    ? { legs: [{ venue: bestSingle.venue, size }], allIn: bestSingle.allIn }
    : null;
  for (let k = 1; k < steps; k++) {
    const x = Math.round((size * k) / steps);
    const y = size - x;
    if (x < a.minOrder || y < b.minOrder) continue;
    const [pa, pb] = [a.allInAt(x), b.allInAt(y)];
    if (pa === null || pb === null) continue;
    const allIn = r5((pa * x + pb * y) / size);
    if (!best || allIn < best.allIn - 1e-9)
      best = {
        legs: [
          { venue: a.venue, size: x },
          { venue: b.venue, size: y },
        ],
        allIn,
      };
  }
  return {
    single,
    best,
    improvementPerContract: best && bestSingle ? r5(bestSingle.allIn - best.allIn) : 0,
    combinedCapacity,
    note: "simulation only: no order is placed",
  };
}

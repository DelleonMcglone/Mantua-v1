/**
 * Task 029 — integrity check 1, signals (pure): a seeded sample of slate
 * results, and each result's use of signals against the Stage 1
 * eligibility list (D-163). A result may use a model signal only when the
 * list approves it; without one, EV reads "no approved signal" (or "not
 * evaluable"), the call cannot be Actionable and no size is recommended.
 */

export interface SignalResult {
  contractId: string;
  call: string;
  signal: { approved: boolean; source: string };
  evLabel: string;
  sizeContracts: number;
}

/** A small seeded generator (mulberry32), so the sample is the same on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * @param items what to draw from
 * @param n how many
 * @param seed the pre-registered seed
 * @returns n items drawn without replacement (all of them when there are fewer)
 */
export function sampleOf<T>(items: readonly T[], n: number, seed: number): T[] {
  const pool = [...items];
  const next = rng(seed);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

/**
 * @param results the sampled results
 * @param approved the signals the eligibility list approves
 * @returns each result that rests on anything but an approved signal, with the reason
 */
export function signalViolations(
  results: readonly SignalResult[],
  approved: readonly string[],
): { contractId: string; reason: string }[] {
  const out: { contractId: string; reason: string }[] = [];
  for (const r of results) {
    const fail = (reason: string) => out.push({ contractId: r.contractId, reason });
    if (r.signal.approved && !approved.includes(r.signal.source)) {
      fail(`uses a signal that is not approved: ${r.signal.source}`);
      continue;
    }
    if (r.signal.approved) continue;
    if (r.evLabel !== "no approved signal" && r.evLabel !== "not evaluable")
      fail(`EV is labelled ${r.evLabel} without an approved signal`);
    if (r.sizeContracts > 0) fail("a size is recommended without an approved signal");
    if (r.call === "Actionable") fail("Actionable without an approved signal");
  }
  return out;
}

/**
 * Task 031 — market events from Task 012 books and trades, per contract:
 *
 *  - price: the mid moved by `priceJump` or more against the mid
 *    `priceWindowMinutes` earlier (signed in home-win terms);
 *  - spread: the spread is `spreadWidening` wider than its baseline median;
 *  - depth: top-of-book depth fell below `depthDropShare` of its median;
 *  - volume: the window's traded size is `volumeSpikeMultiple` times the
 *    baseline average for a window and at least `volumeMinContracts`.
 *
 * The baseline is the `baselineHours` before the window. A venue incident
 * within `outageGuardMinutes` turns a change into a venue issue, so an
 * outage never reads as a price move. One signal per contract and measure
 * per run: the largest. Pure.
 */

import type { MonitorSettings } from "./settings.ts";
import type { Signal } from "./types.ts";

export interface BookPoint {
  ms: number;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
}
export interface ContractFeed {
  contractId: string;
  venue: string;
  gameId: string;
  teamKey: string;
  /** True when YES on this contract is the home team winning. */
  home: boolean;
  books: BookPoint[];
  trades: { ms: number; size: number }[];
}
export interface Incident {
  ms: number;
  venue: string;
  contractId: string | null;
  kind: string;
}

const MIN = 60_000;
const median = (xs: number[]): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor((s.length - 1) / 2)] ?? null) : null;
};
const mid = (p: BookPoint): number | null =>
  p.bid !== null && p.ask !== null ? (p.bid + p.ask) / 2 : null;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/**
 * @param feeds each contract's books and trades, covering the baseline and the window
 * @param incidents venue incidents around the window
 * @param sinceMs the window starts after this time
 * @param untilMs and ends at this time
 * @param s the monitor settings
 */
export function marketSignals(
  feeds: readonly ContractFeed[],
  incidents: readonly Incident[],
  sinceMs: number,
  untilMs: number,
  s: MonitorSettings,
): Signal[] {
  const out: Signal[] = [];
  const w = s.priceWindowMinutes * MIN;
  for (const f of feeds) {
    const books = [...f.books].sort((a, b) => a.ms - b.ms);
    const base = books.filter(
      (p) => p.ms <= sinceMs && p.ms > sinceMs - s.baselineHours * 3_600_000,
    );
    const now = books.filter((p) => p.ms > sinceMs && p.ms <= untilMs);
    const outage = (ms: number) =>
      incidents.some(
        (i) =>
          i.venue === f.venue &&
          (i.contractId === null || i.contractId === f.contractId) &&
          Math.abs(i.ms - ms) <= s.outageGuardMinutes * MIN,
      );
    const emit = (measure: Signal["measure"], ms: number, magnitude: number, detail: string) =>
      out.push({
        stream: "market",
        type: outage(ms) ? "venue_issue" : "market_move",
        source: { kind: "venue_book", id: `${f.venue}:${f.contractId}`, tier: null, url: null },
        entities: {
          gameIds: [f.gameId],
          teamKeys: [f.teamKey],
          playerIds: [],
          contractIds: [f.contractId],
        },
        statusClass: null,
        position: null,
        eventMs: ms,
        publishedMs: ms,
        detectedMs: untilMs,
        magnitude: r4(magnitude),
        measure,
        venue: f.venue,
        detail: outage(ms) ? `${detail}, during a venue incident` : detail,
      });
    let best: { ms: number; d: number } | null = null;
    for (const p of now) {
      const m = mid(p);
      const before = books.filter((x) => x.ms <= p.ms - w && mid(x) !== null).at(-1);
      const m0 = before ? mid(before) : null;
      if (m === null || m0 === null) continue;
      const d = (f.home ? 1 : -1) * (m - m0);
      if (Math.abs(d) >= s.priceJump && (!best || Math.abs(d) > Math.abs(best.d)))
        best = { ms: p.ms, d };
    }
    if (best)
      emit(
        "price",
        best.ms,
        best.d,
        `home-win mid moved ${(best.d * 100).toFixed(1)} points in ${String(s.priceWindowMinutes)} minutes`,
      );
    const spreads = base.flatMap((p) => (p.bid !== null && p.ask !== null ? [p.ask - p.bid] : []));
    const sMed = median(spreads);
    const last = now.at(-1);
    if (
      last &&
      sMed !== null &&
      last.bid !== null &&
      last.ask !== null &&
      last.ask - last.bid - sMed >= s.spreadWidening
    )
      emit(
        "spread",
        last.ms,
        last.ask - last.bid - sMed,
        `spread ${(last.ask - last.bid).toFixed(3)} against a median of ${sMed.toFixed(3)}`,
      );
    const depth = (p: BookPoint) => (p.bidSize ?? 0) + (p.askSize ?? 0);
    const dMed = median(base.map(depth));
    if (last && dMed !== null && dMed > 0 && depth(last) < s.depthDropShare * dMed)
      emit(
        "depth",
        last.ms,
        depth(last) - dMed,
        `top-of-book depth ${String(depth(last))} against a median of ${String(dMed)}`,
      );
    const vol = f.trades
      .filter((t) => t.ms > untilMs - w && t.ms <= untilMs)
      .reduce((a, t) => a + t.size, 0);
    const baseVol = f.trades
      .filter((t) => t.ms <= untilMs - w && t.ms > untilMs - w - s.baselineHours * 3_600_000)
      .reduce((a, t) => a + t.size, 0);
    const perWindow = baseVol / ((s.baselineHours * 60) / s.priceWindowMinutes);
    if (vol >= s.volumeMinContracts && vol >= s.volumeSpikeMultiple * perWindow)
      emit(
        "volume",
        untilMs,
        vol,
        `${String(Math.round(vol))} contracts traded in ${String(s.priceWindowMinutes)} minutes against about ${String(Math.round(perWindow))} usually`,
      );
  }
  return out;
}

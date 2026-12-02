/**
 * Task 027 — the paper engine's simulation settings (`docs/paper/sim-settings.json`)
 * as versioned data. Each simulated fill records the version it used.
 *
 * A version may make fills worse (more conservative) at once. A version
 * that makes any setting more generous is accepted only with the owner's
 * confirmation and a note; otherwise the reader refuses it and the version
 * before stays in force. Nothing in the code writes the file. Pure apart
 * from reading it.
 */

import { readFileSync } from "node:fs";

export interface SimSettings {
  /** Decision to arrival at the venue's book, ms. */
  latencyMs: number;
  /** Share of a trade exactly at a resting order's price that fills it. */
  atLimitFillShare: number;
  /** Ticks the other side must move through a resting price before the book alone fills it. */
  clearPastTicks: number;
  /** How long a paper fill's taken depth stays unavailable to later paper orders, ms. */
  impactWindowMs: number;
  /** How long an order waits for a current book before it is cancelled, ms. */
  staleWaitMs: number;
  /** What a trade without a size does to resting orders: only "no_fill" is defined. */
  unknownTradeSize: string;
  optimismHorizonMs: number;
  optimismThresholdPerContract: number;
  optimismMinFills: number;
}
export interface SimVersion {
  version: number;
  validFrom: number;
  recordedAt: number;
  setBy: string;
  ownerConfirmed: boolean;
  note: string;
  settings: SimSettings;
}

const FILE = new URL("../../../../docs/paper/sim-settings.json", import.meta.url);

/** For each setting, true when a higher value gives better (more generous) fills. */
const HIGHER_IS_GENEROUS: Readonly<Record<string, boolean>> = {
  latencyMs: false,
  atLimitFillShare: true,
  clearPastTicks: false,
  impactWindowMs: false,
  staleWaitMs: true,
  optimismThresholdPerContract: true,
  optimismMinFills: true,
};

/**
 * @param a the version in force
 * @param b the version after it
 * @returns the settings b makes more generous than a
 */
export function generousChanges(a: SimSettings, b: SimSettings): string[] {
  const out: string[] = [];
  for (const [k, up] of Object.entries(HIGHER_IS_GENEROUS)) {
    const [x, y] = [a[k as keyof SimSettings] as number, b[k as keyof SimSettings] as number];
    if ((up && y > x) || (!up && y < x)) out.push(k);
  }
  if (a.unknownTradeSize !== b.unknownTradeSize) out.push("unknownTradeSize");
  return out;
}

/**
 * The accepted versions, oldest first, and the refused ones with why.
 * @param url the settings file (injectable for tests)
 */
export function readSimSettings(url: URL = FILE): {
  versions: SimVersion[];
  refused: { version: number; why: string }[];
} {
  const doc = JSON.parse(readFileSync(url, "utf8")) as { versions: Record<string, unknown>[] };
  const all = doc.versions
    .map(
      (v) =>
        ({
          ...v,
          validFrom: Date.parse(String(v["validFrom"])),
          recordedAt: Date.parse(String(v["recordedAt"])),
        }) as SimVersion,
    )
    .sort((a, b) => a.version - b.version);
  const versions: SimVersion[] = [];
  const refused: { version: number; why: string }[] = [];
  for (const v of all) {
    const prev = versions.at(-1);
    const generous = prev ? generousChanges(prev.settings, v.settings) : [];
    if (generous.length > 0 && !(v.ownerConfirmed && v.note.trim().length > 0)) {
      refused.push({
        version: v.version,
        why: `makes ${generous.join(", ")} more generous without the owner's confirmation and note`,
      });
      continue;
    }
    versions.push(v);
  }
  return { versions, refused };
}

/**
 * @param versions accepted versions
 * @param t unix ms
 * @returns the version in force at t, or null before the first
 */
export function simSettingsAt(versions: readonly SimVersion[], t: number): SimVersion | null {
  return (
    versions
      .filter((v) => v.validFrom <= t)
      .sort((a, b) => b.validFrom - a.validFrom || b.version - a.version)
      .at(0) ?? null
  );
}

/**
 * Task 031 — the event monitor's thresholds, as versioned data
 * (`docs/events/monitor-settings.json`). Every event records the version
 * it was detected under. Nothing in the code writes the file. Pure apart
 * from reading it.
 */

import { readFileSync } from "node:fs";

export interface MonitorSettings {
  newsMinImportance: "high" | "medium" | "low";
  priceJump: number;
  priceWindowMinutes: number;
  spreadWidening: number;
  depthDropShare: number;
  volumeSpikeMultiple: number;
  volumeMinContracts: number;
  baselineHours: number;
  outageGuardMinutes: number;
  unexplainedWindowBeforeMinutes: number;
  unexplainedWindowAfterMinutes: number;
  mergeWindowHours: number;
  marketMergeMinutes: number;
  severeMove: number;
  severeUnexplained: number;
  latencyTargetMinutes: { news: number; status: number; market: number; alert: number };
  behindAfterMinutes: number;
}
export interface MonitorSettingsVersion {
  version: number;
  validFrom: number;
  settings: MonitorSettings;
}

const FILE = new URL("../../../../docs/events/monitor-settings.json", import.meta.url);

/** @param url the settings file (injectable for tests) @returns the versions, oldest first */
export function readMonitorSettings(url: URL = FILE): MonitorSettingsVersion[] {
  const doc = JSON.parse(readFileSync(url, "utf8")) as { versions: Record<string, unknown>[] };
  return doc.versions
    .map((v) => ({ ...v, validFrom: Date.parse(String(v["validFrom"])) }) as MonitorSettingsVersion)
    .sort((a, b) => a.version - b.version);
}

/**
 * @param t unix ms
 * @param versions every version (read from the file when omitted)
 * @returns the version in force at t
 * @throws when none is in force
 */
export function monitorSettingsAt(
  t: number,
  versions = readMonitorSettings(),
): MonitorSettingsVersion {
  const v = versions.filter((x) => x.validFrom <= t).at(-1);
  if (!v) throw new Error("no event monitor settings in force");
  return v;
}

/** The settings in force now, for tests and the runner. */
export const S1 = (): MonitorSettings =>
  monitorSettingsAt(Date.parse("2026-11-23T00:00:00Z")).settings;

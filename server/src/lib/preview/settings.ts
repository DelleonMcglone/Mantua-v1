/**
 * Task 028 — the preview's expiry and price tolerance, as versioned data
 * (`docs/preview/settings.json`). Every preview records the version it
 * used. Nothing in the code writes the file. Pure apart from reading it.
 */

import { readFileSync } from "node:fs";

export interface PreviewSettings {
  /** Seconds a preview stays valid after it is created. */
  expirySeconds: number;
  /** The worst-price move, per contract, that invalidates a preview. */
  priceTolerance: number;
}
export interface PreviewSettingsVersion {
  version: number;
  validFrom: number;
  note: string;
  settings: PreviewSettings;
}

const FILE = new URL("../../../../docs/preview/settings.json", import.meta.url);

/** @param url the settings file (injectable for tests) @returns the versions, oldest first */
export function readPreviewSettings(url: URL = FILE): PreviewSettingsVersion[] {
  const doc = JSON.parse(readFileSync(url, "utf8")) as { versions: Record<string, unknown>[] };
  return doc.versions
    .map((v) => ({ ...v, validFrom: Date.parse(String(v["validFrom"])) }) as PreviewSettingsVersion)
    .sort((a, b) => a.version - b.version);
}

/**
 * @param versions every version
 * @param t unix ms
 * @returns the version in force at t
 * @throws when none is in force: no preview can be made
 */
export function previewSettingsAt(
  versions: readonly PreviewSettingsVersion[],
  t: number,
): PreviewSettingsVersion {
  const v = versions.filter((x) => x.validFrom <= t).at(-1);
  if (!v) throw new Error("no trade preview settings in force");
  return v;
}

/**
 * Task 025 — the owner's attribution settings as versioned data
 * (`docs/attribution/settings.json`): the execution tolerance of the
 * process grade, the fewest trades a finding needs, and the significance
 * level and power of the sample-size estimate.
 */

import { readFileSync } from "node:fs";

export interface AttributionSettings {
  version: number;
  validFrom: number;
  executionTolerance: number;
  minTradesForFinding: number;
  alpha: number;
  power: number;
}
export const ATTRIBUTION_SETTINGS_URL = new URL(
  "../../../../docs/attribution/settings.json",
  import.meta.url,
);

/** The version in force at a time; the first before any is in force. */
export function attributionSettingsAt(
  t: number,
  url: URL = ATTRIBUTION_SETTINGS_URL,
): AttributionSettings {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    versions: (Omit<AttributionSettings, "validFrom"> & { validFrom: string })[];
  };
  const all = doc.versions
    .map((v) => ({ ...v, validFrom: Date.parse(v.validFrom) }))
    .sort((a, b) => a.validFrom - b.validFrom);
  const v = all.filter((x) => x.validFrom <= t).at(-1) ?? all.at(0);
  if (!v) throw new Error("no attribution settings");
  return v;
}

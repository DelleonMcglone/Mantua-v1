/**
 * Task 011 — classifies the differences between the vault evaluation and
 * its logged reproduction (compareRuns paths). A model with any difference
 * other than an adjusted q-value is "not reproduced"; a q-value of a model
 * that is otherwise identical moved only because another p-value in its
 * Benjamini–Hochberg family moved; verdicts and segment readings that
 * changed are counted on their own. Pure.
 */

interface Run {
  lines: { model: string }[];
  segmentMap: { model: string }[];
}

export interface ReproductionSummary {
  differences: number;
  notReproduced: string[];
  qOnly: number;
  verdictChanged: number;
}

const isQ = (field: string) => /(^|\.)q(\.|$)/.test(field);

export function reproductionSummary(diffs: readonly string[], run: Run): ReproductionSummary {
  const parsed = diffs.map((d) => {
    const [where, index, ...rest] = (d.split(":")[0] ?? "").split(".");
    const field = rest.join(".");
    const row = (where === "lines" ? run.lines : run.segmentMap).at(Number(index));
    return { model: row?.model ?? where, field };
  });
  const raw = new Set(parsed.filter((p) => !isQ(p.field)).map((p) => p.model));
  return {
    differences: diffs.length,
    notReproduced: [...raw].sort(),
    qOnly: parsed.filter((p) => isQ(p.field) && !raw.has(p.model)).length,
    verdictChanged: parsed.filter((p) => /(^|\.)(verdict|reading)$/.test(p.field)).length,
  };
}

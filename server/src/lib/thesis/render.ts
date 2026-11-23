/**
 * Task 021 — a thesis and the thesis report as markdown: the prose by
 * section, the structured table with each row's field and source, the
 * monitoring list, and the review aggregate. The text states what the
 * thesis and the reviews hold and nothing else. Pure.
 */

import type { aggregate } from "./aggregate.ts";
import { LABELS } from "./review.ts";
import { SECTION_IDS, SECTION_TITLES, THESIS_NOTE, type Thesis } from "./types.ts";

type Aggregate = ReturnType<typeof aggregate>;
const n = (x: string | number | boolean | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);

/** @param t the thesis @param title an optional heading above it */
export function renderThesis(t: Thesis, title?: string): string[] {
  const prose = SECTION_IDS.flatMap((s) => {
    const text = t.sentences
      .filter((x) => x.section === s)
      .map((x) => x.text)
      .join(" ");
    return text ? [`**${SECTION_TITLES[s]}.** ${text}`, ""] : [];
  });
  return [
    `### ${title ?? t.sentences.at(0)?.text ?? t.contractId}`,
    "",
    `${t.call}, rules version ${String(t.rulesVersion)}, written ${new Date(t.asOf).toISOString()} by ${t.writer}. ${String(t.words)} words. Checks: ${t.checks.ok ? "passed" : "FAILED"} (market's case ${String(t.checks.balance.marketWords)} words, Mantua's ${String(t.checks.balance.mantuaWords)}).`,
    "",
    ...prose,
    "| Section | Field | Value | Read from | Source |",
    "| --- | --- | --- | --- | --- |",
    ...SECTION_IDS.flatMap((s) =>
      t.sections[s].map(
        (r) =>
          `| ${SECTION_TITLES[s]} | ${r.label} | ${n(r.value)} | \`${r.field}\` | ${r.source} |`,
      ),
    ),
    "",
    ...externalLines(t),
    "Monitoring checklist:",
    "",
    ...t.monitoring.map((m) => `- ${m.watch}: ${m.threshold} (${m.source})`),
    "",
  ];
}

/** Task 030: the external evidence, each sentence with the findings it cites, and the source rows. */
function externalLines(t: Thesis): string[] {
  const e = t.externalEvidence;
  return [
    `**External evidence.** ${e.note}`,
    "",
    ...e.sentences.map((s) => `- ${s.text} [${s.findingIds.join(", ")}]`),
    ...(e.rows.length
      ? [
          "",
          "| Finding | Sources | Published | In Mantua's inputs |",
          "| --- | --- | --- | --- |",
          ...e.rows.map((r) => `| ${r.finding} | ${r.sources} | ${r.published} | ${r.inMantua} |`),
        ]
      : []),
    "",
  ];
}

/** @param a the aggregate of every stored review */
export function renderAggregate(a: Aggregate): string[] {
  return [
    ...(a.note ? [`${a.note.charAt(0).toUpperCase()}${a.note.slice(1)}.`, ""] : []),
    "| Review label | Theses |",
    "| --- | --- |",
    ...LABELS.map((l) => `| ${l} | ${String(a.labels[l])} |`),
    "",
    `Closing line value: mean ${n(a.closingLineValue.mean)} on ${String(a.closingLineValue.n)} theses with a closing price. P&L of traded theses: ${String(a.pnlUsd)} dollars.`,
    "",
    ...(a.byDisagreement.length
      ? [
          "| Disagreement type | Theses | Won | Lost | Mean closing line value |",
          "| --- | --- | --- | --- | --- |",
          ...a.byDisagreement.map(
            (d) =>
              `| ${d.disagreement} | ${String(d.n)} | ${String(d.won)} | ${String(d.lost)} | ${n(d.meanClv)} |`,
          ),
          "",
        ]
      : []),
    ...(a.byFactor.length
      ? [
          "Factor results, as data for Task 009's track record (nothing is changed automatically):",
          "",
          "| Factor | Held | Failed | Unverifiable | Won when held | Won when failed |",
          "| --- | --- | --- | --- | --- | --- |",
          ...a.byFactor.map(
            (f) =>
              `| ${f.factor} | ${String(f.held)} | ${String(f.failed)} | ${String(f.unverifiable)} | ${String(f.wonWhenHeld)} | ${String(f.wonWhenFailed)} |`,
          ),
          "",
        ]
      : []),
  ];
}

/**
 * @param v the run (null when the database has no venue tables), the reviews written by it, and the aggregate
 * @returns the report as markdown
 */
export function renderReport(v: {
  at: number;
  recording: boolean;
  run: {
    calls: Record<string, number>;
    theses: Thesis[];
    recorded: { contractId: string; version: number; changed: string[] }[];
    refused: { contractId: string; reason: string }[];
    invalidated: string[];
  } | null;
  reviewed: number;
  aggregate: Aggregate;
}): string {
  const r = v.run;
  return [
    `# Investment theses — ${new Date(v.at).toISOString()}`,
    "",
    `**${THESIS_NOTE}**`,
    "",
    "## This run",
    "",
    ...(r
      ? [
          `Calls on the slate: ${String(r.calls["Actionable"] ?? 0)} actionable, ${String(r.calls["Wait"] ?? 0)} wait, ${String(r.calls["Investigate"] ?? 0)} investigate, ${String(r.calls["Pass"] ?? 0)} pass. A Pass has no thesis.`,
          "",
          `${String(r.theses.length)} theses generated, ${String(r.refused.length)} refused by a check, ${String(r.recorded.length)} versions recorded, ${String(r.invalidated.length)} invalidated, ${String(v.reviewed)} reviewed.${v.recording ? "" : " Nothing was recorded (read-only)."}`,
          "",
          ...(r.theses.length === 0
            ? [
                "No thesis on this slate. With no actionable, wait or investigate call, that is a normal result.",
                "",
              ]
            : r.theses.flatMap((t) => renderThesis(t))),
          ...r.refused.map(
            (x) => `- Refused, not shipped: ${x.contractId.slice(0, 14)}… ${x.reason}`,
          ),
        ]
      : ["This database has no venue tables: there is no slate.", ""]),
    "## Reviews of settled theses",
    "",
    ...renderAggregate(v.aggregate),
  ].join("\n");
}

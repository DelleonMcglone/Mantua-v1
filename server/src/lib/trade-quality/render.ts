/**
 * Task 020 — the week's slate view and the track record as markdown.
 * Calls are grouped by type: actionable ones in the order the slate ranked
 * them (conservative net EV per dollar), waits by trigger time, each
 * investigate with what to check, and passes by reason. The text states
 * what the assessments hold and nothing else. Pure.
 */

import type { assessSlate } from "./assess-read.ts";
import type { trackRecord } from "./track.ts";
import { NOTE, type Assessment } from "./types.ts";

type Slate = Awaited<ReturnType<typeof assessSlate>>;
type Track = ReturnType<typeof trackRecord>;
const n = (x: number | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);
const short = (a: Assessment): string => `${a.contractId.slice(0, 14)}… ${a.side}`;
const when = (t: number): string => new Date(t).toISOString().replace(".000Z", "Z");

/** @param s the assessed slate */
export function renderSlate(s: Slate): string[] {
  const reasons = new Map<string, number>();
  for (const a of s.pass) for (const r of a.reasons) reasons.set(r, (reasons.get(r) ?? 0) + 1);
  return [
    `${String(s.all.length)} opportunities assessed at ${when(s.asOf)}: ${String(s.actionable.length)} actionable, ${String(s.wait.length)} wait, ${String(s.investigate.length)} investigate, ${String(s.pass.length)} pass.`,
    "",
    ...(s.note ? [s.note, ""] : []),
    `Venues: ${s.venues}.`,
    "",
    "### Actionable (ready for a trade preview), by conservative net EV per dollar",
    "",
    ...(s.actionable.length === 0
      ? ["None."]
      : [
          "| Contract | Contracts | Dollars | Net EV per contract | Interval | Low end per dollar | Robustness | Stops being actionable if |",
          "| --- | --- | --- | --- | --- | --- | --- | --- |",
          ...s.actionable.map(
            (a) =>
              `| ${short(a)} | ${n(a.actionable?.contracts)} | ${n(a.actionable?.dollars)} | ${n(a.actionable?.netEvPerContract)} | ${n(a.actionable?.netEvInterval[0])} to ${n(a.actionable?.netEvInterval[1])} | ${n(a.rankKey)} | ${a.actionable?.robustness ?? "—"} | ${(a.actionable?.invalidatedIf ?? []).join("; ")} |`,
          ),
        ]),
    "",
    "### Wait, by trigger time",
    "",
    ...(s.wait.length === 0
      ? ["None."]
      : [
          "| Contract | Trigger | At | Actionable if | Pass if |",
          "| --- | --- | --- | --- | --- |",
          ...s.wait.map(
            (a) =>
              `| ${short(a)} | ${a.wait?.trigger ?? "—"} | ${a.wait ? when(a.wait.at) : "—"} | ${a.wait?.actionableIf ?? "—"} | ${a.wait?.passIf ?? "—"} |`,
          ),
        ]),
    "",
    "### Investigate",
    "",
    ...(s.investigate.length === 0
      ? ["None."]
      : s.investigate.map((a) => `- ${short(a)}. To check: ${a.toCheck.join("; ")}.`)),
    "",
    "### Pass",
    "",
    ...(s.pass.length === 0
      ? ["None."]
      : [
          "| Reason | Opportunities |",
          "| --- | --- |",
          ...[...reasons.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([r, c]) => `| ${r} | ${String(c)} |`),
        ]),
    "",
  ];
}

/**
 * @param title which calls these are (recorded, or a replay)
 * @param t their track record
 */
export function renderTrack(title: string, t: Track): string[] {
  const row = (name: string, c: Track["actionable"]) =>
    `| ${name} | ${String(c.n)} | ${n(c.mean)} | ${c.lo === null ? "—" : `${String(c.lo)} to ${String(c.hi)}`} |`;
  return [
    `### ${title}`,
    "",
    ...(t.note ? [`${t.note.charAt(0).toUpperCase()}${t.note.slice(1)}.`, ""] : []),
    "| Measure (per contract, after costs) | n settled | Mean | 95% interval |",
    "| --- | --- | --- | --- |",
    row("Actionable: realized result", t.actionable),
    row("Pass: realized result had it been traded", t.pass),
    row("Wait: result at the trigger less result at the original time", t.waitGain),
    row("Investigate, later Actionable: realized result", t.investigateResults.thenActionable),
    row("Investigate, later Pass: realized result", t.investigateResults.thenPass),
    "",
    `Investigate calls: ${String(t.investigate.n)}; later Actionable ${n(t.investigate.resolvedToActionable)}, later Pass ${n(t.investigate.resolvedToPass)} (shares).`,
    `Calibration of Actionable (realized ÷ predicted net EV): ${n(t.calibration.realizedOverPredicted)} on ${String(t.calibration.n)} settled calls${t.calibration.ci ? `, 95% interval ${String(t.calibration.ci.lo)} to ${String(t.calibration.ci.hi)}` : ""}.`,
    "",
    ...(t.proposals.length
      ? ["Proposals for the owner:", "", ...t.proposals.map((p) => `- ${p}`), ""]
      : []),
  ];
}

/**
 * @param v the slate (null when the database has no venue tables), what this run recorded, and both track records
 * @returns the report as markdown
 */
export function renderReport(v: {
  at: number;
  slate: Slate | null;
  recordedThisRun: { recorded: number; waitsResolved: number } | null;
  recorded: Track;
  replay: Track;
}): string {
  return [
    `# Trade quality calls — ${when(v.at)}`,
    "",
    `**${NOTE}** "Actionable" means ready for a trade preview.`,
    "",
    "## The week's slate",
    "",
    ...(v.slate
      ? renderSlate(v.slate)
      : ["This database has no venue tables: there is no slate to assess.", ""]),
    v.recordedThisRun
      ? `This run recorded ${String(v.recordedThisRun.recorded)} new or changed calls and resolved ${String(v.recordedThisRun.waitsResolved)} waits.`
      : "This run recorded nothing (read-only).",
    "",
    "## Track record (out of sample)",
    "",
    "Closing line value is not measured: no closing price is stored with a call.",
    "",
    ...renderTrack("Recorded calls", v.recorded),
    ...renderTrack("Replay on settled contracts with stored books (never the vault)", v.replay),
  ].join("\n");
}

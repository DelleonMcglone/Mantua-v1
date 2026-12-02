/**
 * Task 030 — the status vocabulary: the words sources use for a player's
 * availability, mapped to a few classes. Classes drive the faithfulness
 * check (a claim may not state a class its source does not), conflict
 * detection (available against unavailable) and the "already in Mantua"
 * comparison with Task 004's report statuses.
 */

export const STATUS_CLASSES = [
  "out",
  "injured_reserve",
  "suspended",
  "doubtful",
  "questionable",
  "available",
] as const;
export type StatusClass = (typeof STATUS_CLASSES)[number];

/** Phrases per class, most specific first; matched on word boundaries, case-insensitive. */
const PHRASES: readonly (readonly [StatusClass, readonly string[]])[] = [
  ["injured_reserve", ["injured reserve", "placed on ir", "on ir", "ir-r", "\\bir\\b"]],
  ["suspended", ["suspended", "suspension"]],
  [
    "out",
    [
      "ruled out",
      "will not play",
      "won't play",
      "will miss",
      "inactive",
      "sidelined",
      "out for",
      "season-ending",
      "\\bout\\b",
    ],
  ],
  ["doubtful", ["doubtful"]],
  ["questionable", ["questionable", "game-time decision", "day-to-day"]],
  [
    "available",
    [
      "expected to play",
      "will play",
      "will start",
      "cleared",
      "activated",
      "\\breturn(s|ed|ing)?\\b",
      "no injury designation",
      "\\bactive\\b",
    ],
  ],
];

const re = (p: string): RegExp =>
  new RegExp(p.startsWith("\\b") ? p : `\\b${p.replace(/[.*+?^${}()|[\]]/g, "\\$&")}\\b`, "i");

/**
 * @param text a claim, an excerpt or a source's status field
 * @returns every status class the text states, most specific first
 */
export function statusClasses(text: string): StatusClass[] {
  const out: StatusClass[] = [];
  for (const [cls, phrases] of PHRASES)
    if (phrases.some((p) => re(p).test(text)) && !out.includes(cls)) out.push(cls);
  return out;
}

/** @returns the single class a text states, or null when it states none */
export function statusClass(text: string | null): StatusClass | null {
  return text ? (statusClasses(text)[0] ?? null) : null;
}

const UNAVAILABLE: readonly StatusClass[] = ["out", "injured_reserve", "suspended", "doubtful"];

/**
 * @returns true when the two classes cannot both hold for the same game:
 *   available against out, IR, suspended or doubtful. Questionable
 *   contradicts neither.
 */
export function contradicts(a: StatusClass, b: StatusClass): boolean {
  return (
    (a === "available" && UNAVAILABLE.includes(b)) || (b === "available" && UNAVAILABLE.includes(a))
  );
}

/** Task 004 report status → class (Out, Doubtful, Questionable). */
export function fromReportStatus(s: "Out" | "Doubtful" | "Questionable"): StatusClass {
  return s === "Out" ? "out" : s === "Doubtful" ? "doubtful" : "questionable";
}

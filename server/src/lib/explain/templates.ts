/**
 * Task 009 — the summary's sentence templates and number formats, shared
 * by the writer (summary.ts) and the faithfulness check (faithful.ts), so
 * every sentence the summary can contain is a template whose slots are
 * values from the structured explanation. Pure.
 */

export const fmt = {
  pct: (p: number): string => `${(p * 100).toFixed(1)}%`,
  abs1: (x: number): string => Math.abs(x).toFixed(1),
  lo2: (x: number): string => x.toFixed(2),
  lo3: (x: number): string => x.toFixed(3),
  share: (s: number): string => `${(s * 100).toFixed(0)}%`,
  int: (n: number): string => String(n),
};

export const ADVICE_SENTENCE = {
  "investigate further": "Investigate further.",
  "wait for more information": "Wait for more information.",
  "defer to the market": "Defer to the market.",
} as const;

/** Sentence patterns; each capture group is a slot that must trace to the explanation. */
export const TEMPLATES: readonly RegExp[] = [
  /^Market: (\d+\.\d%) home win at (kickoff − \d+ h(?: forecast at kickoff − \d+ h)?)\.$/,
  /^No market at as_of, so the models are compared with each other only\.$/,
  /^Synthesis: (\d+\.\d%|none) \(version ([^)\s]+)\); the evidence flag is (on|off)\.$/,
  /^Every model is within (\d+\.\d\d) log-odds of the market\.$/,
  /^Model (\S+) is (\d+\.\d) points (above|below) the market \(([a-z ,()-]+)\)\.$/,
  /^Largest source: ([A-Za-z ()-]+) \((\d+%) of the gap's parts\)\.$/,
  /^Track record for ([a-z ]+) on ([A-Za-z ()-]+), (kickoff − \d+ h(?: forecast at kickoff − \d+ h)?): ([a-z ]+) \(n (\d+), loss difference (-?\d+\.\d{3}) \[(-?\d+\.\d{3}), (-?\d+\.\d{3})\]\)\.$/,
  /^No track record for ([a-z ]+) at (kickoff − \d+ h(?: forecast at kickoff − \d+ h)?)\.$/,
  /^(Investigate further|Wait for more information|Defer to the market)\.$/,
];

/** Words a summary may never contain: it explains, it does not advise a trade. */
export const TRADE_WORDS =
  /\b(bet|bets|betting|wager|buy|sell|stake|trade|trades|trading|take the|back the|fade)\b/i;

/** Splits a summary into sentences (each starts with a capital letter). */
export const sentences = (s: string): string[] =>
  s.split(/(?<=\.)\s+(?=[A-Z])/).filter((x) => x.length > 0);

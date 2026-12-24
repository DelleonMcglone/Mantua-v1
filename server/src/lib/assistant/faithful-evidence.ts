/**
 * The numbers this turn's tool results hold, for the faithfulness check:
 * each with its sign, its unit when it has one, and whether its own label
 * says it is the size of a loss ("maxLossUsd: 4.27"). Dates, game ids,
 * clock times, hashes and long contract ids are not amounts: a date is
 * kept as a date, so its day never supports a count.
 *
 * Every lookup is a binary search and every pattern reads the text once,
 * so the cost grows with the size of the results and not with its square.
 */

/** "" is a plain number: a JSON number, or one written with no unit. */
export type Unit = "" | "$" | "%" | "¢" | "points" | "bps";
export type Sign = "negative" | "positive" | "zero";

export interface Evidence {
  /** is there a value of this sign and unit whose size is within `tol` of `size`? */
  has(size: number, tol: number, unit: Unit, sign: Sign, lossSizeOnly?: boolean): boolean;
  /** `MM-DD` and `YYYY-MM-DD` of every date */
  dates: ReadonlySet<string>;
  years: ReadonlySet<string>;
  /** NFL weeks, from game ids */
  weeks: ReadonlySet<number>;
  /** contract ids and other digit runs too long to be amounts */
  ids: ReadonlySet<string>;
  /** every string, lower-cased */
  text: string;
}

export const ID_DIGITS = 16;
export const MINUS = "−-﹣－";
/** One written number. A comma groups thousands only. */
export const NUMBER = /(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?|\.\d+/g;
export const UNIT =
  /^[ \t]{0,3}(%|¢|bps\b|basis points?\b|percentage points?\b|percent\b|points?\b|pts?\b|cents?\b)/i;
const LOSS_LABEL = /loss|lose|lost|down|drop|declin|fall|fell/i;
const DATE =
  /\b(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?)?/g;
const GAME_ID = /\b(\d{4})_(\d{2})_[A-Z]{2,3}_[A-Z]{2,3}\b/g;
const CLOCK = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
/** UUIDs, 0x hashes and hex runs that mix digits and letters. */
const HASH =
  /\b0x[0-9a-f]+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b[0-9a-f]{8,64}\b/gi;
const PLAIN_NUMBER = /^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d{1,3})?\s*$/i;

/** @returns the unit a written suffix names */
export function unitOf(suffix: string): Unit {
  const s = suffix.toLowerCase();
  if (s === "%" || s === "percent") return "%";
  if (s === "¢" || s.startsWith("cent")) return "¢";
  if (s === "bps" || s.startsWith("basis")) return "bps";
  return s === "" ? "" : "points";
}

/**
 * @param text the text a number was found in
 * @param at where the number starts
 * @returns the sign written against it ("-3", "−$3", "$-3"), and whether a "$" is
 */
export function signAt(text: string, at: number): { sign: -1 | 0 | 1; dollar: boolean } {
  let i = at - 1;
  let sign: -1 | 0 | 1 = 0;
  let dollar = false;
  for (let k = 0; k < 2 && i >= 0; k += 1) {
    const c = text.charAt(i);
    if (c === "$" && !dollar) dollar = true;
    else if (sign === 0 && (MINUS.includes(c) || c === "–" || c === "+")) {
      // After a digit, a letter or a unit it joins two things ("3-7", "T-90"): not a sign.
      if (/[\p{L}\p{N}_%¢)]/u.test(text.charAt(i - 1))) break;
      sign = c === "+" ? 1 : -1;
    } else break;
    i -= 1;
  }
  return { sign, dollar };
}

/** @returns everything the results state, ready to look up */
export function evidenceIn(results: readonly unknown[]): Evidence {
  const bins = new Map<string, number[]>();
  const strings: string[] = [];
  const dates = new Set<string>();
  const years = new Set<string>();
  const weeks = new Set<number>();
  const ids = new Set<string>();
  const add = (v: number, unit: Unit, lossSize: boolean): void => {
    if (!Number.isFinite(v)) return;
    const sign: Sign = v < 0 ? "negative" : v > 0 ? "positive" : "zero";
    for (const k of lossSize ? [`${unit}|${sign}`, `${unit}|${sign}|loss`] : [`${unit}|${sign}`]) {
      const bin = bins.get(k);
      if (bin) bin.push(Math.abs(v));
      else bins.set(k, [Math.abs(v)]);
    }
  };
  const readText = (s: string, lossSize: boolean): void => {
    const body = s
      .replace(DATE, (_m, y: string, m: string, d: string) => {
        dates.add(`${m}-${d}`).add(`${y}-${m}-${d}`);
        years.add(y);
        return " ";
      })
      .replace(GAME_ID, (_m, y: string, w: string) => {
        years.add(y);
        weeks.add(Number(w));
        return " ";
      })
      .replace(HASH, (m) => (/^\d+$/.test(m) ? m : " "))
      .replace(CLOCK, " ");
    for (const m of body.matchAll(NUMBER)) {
      const digits = m[0].replace(/,/g, "");
      if (digits.length >= ID_DIGITS && !digits.includes(".")) {
        ids.add(digits);
        continue;
      }
      const { sign, dollar } = signAt(body, m.index);
      const end = m.index + m[0].length;
      const v = Number(digits) * (sign || 1);
      const unit = dollar ? "$" : unitOf(UNIT.exec(body.slice(end, end + 24))?.[1] ?? "");
      add(v, unit, lossSize);
      if (unit === "%" || unit === "¢") add(v / 100, "", lossSize);
      if (unit === "bps") add(v / 10_000, "", lossSize);
    }
  };
  const walk = (v: unknown, label: string, around: boolean): void => {
    const lossSize = around || LOSS_LABEL.test(label);
    if (typeof v === "number") {
      add(v, "", lossSize);
      if (/pct|percent/i.test(label)) add(v, "%", lossSize);
      else if (/cents/i.test(label)) add(v, "¢", lossSize);
      else if (/bps/i.test(label)) add(v, "bps", lossSize);
    } else if (typeof v === "string") {
      strings.push(v);
      if (v.length < ID_DIGITS && PLAIN_NUMBER.test(v)) walk(Number(v), label, around);
      else readText(v, lossSize || LOSS_LABEL.test(v));
    } else if (Array.isArray(v)) for (const x of v) walk(x, label, around);
    else if (v && typeof v === "object") {
      const entries = Object.entries(v);
      // A row that names itself ("limit: daily loss") labels the numbers beside it.
      const named = entries.some(
        ([, x]) => typeof x === "string" && x.length <= 80 && LOSS_LABEL.test(x),
      );
      for (const [k, x] of entries) walk(x, k, named || (around && typeof x !== "object"));
    }
  };
  for (const r of results) walk(r, "", false);
  for (const bin of bins.values()) bin.sort((a, b) => a - b);
  return {
    dates,
    years,
    weeks,
    ids,
    text: strings.join(" \n ").toLowerCase(),
    has(size, tol, unit, sign, lossSizeOnly = false) {
      const bin = bins.get(`${unit}|${sign}${lossSizeOnly ? "|loss" : ""}`);
      if (!bin) return false;
      let lo = 0;
      let hi = bin.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if ((bin[mid] ?? 0) < size - tol) lo = mid + 1;
        else hi = mid;
      }
      return lo < bin.length && (bin[lo] ?? Infinity) <= size + tol;
    },
  };
}

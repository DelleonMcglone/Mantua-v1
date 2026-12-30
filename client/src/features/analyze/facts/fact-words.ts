/**
 * How the fact cards word a time, a status, a score and a note. Times are
 * Eastern, as the leagues' are. A note reaches the card only as sentences
 * meant for a reader: the results also carry instructions to the model and
 * the names of tools and tables, and those are left out. Pure.
 */
import { plainProse } from "../../agent/plain-prose.ts";
import { bps, count, iso, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import { pct } from "../../visualizations/viz-format.ts";

const ET = "America/New_York";
const DATE_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: ET,
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: ET,
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "Thu, Dec 10, 8:15 PM ET" from a timestamp, or null. */
export function easternTime(v: unknown): string | null {
  const t = iso(v);
  return t === null ? null : `${DATE_TIME.format(new Date(t))} ET`;
}

/** "Dec 10, 2026" on the Eastern calendar from a timestamp, or null. */
export function easternDay(v: unknown): string | null {
  const t = iso(v);
  return t === null ? null : DAY.format(new Date(t));
}

/** "Dec 10, 2026" from a calendar day ("2026-12-10"), or null. */
export function calendarDay(v: unknown): string | null {
  const s = str(v);
  // Noon UTC is the same calendar day in Eastern time.
  return s !== null && /^\d{4}-\d{2}-\d{2}$/.test(s) ? easternDay(`${s}T12:00:00Z`) : null;
}

const LABEL = /^([A-Z][a-z]{2}) (\d{4}-\d{2}-\d{2})(?: (\d{2}):(\d{2}) E[SD]T)?(.*)$/;

/** The server's "Mon 2026-12-07 20:15 EST" as "Mon, Dec 7, 8:15 PM ET". */
export function kickoff(v: unknown): string | null {
  const label = str(v);
  const m = label === null ? null : LABEL.exec(label);
  if (m === null) return label;
  const day = calendarDay(m[2]);
  if (day === null) return label;
  const date = `${m[1]}, ${day.replace(/, \d{4}$/, "")}`;
  if (!m[3]) return `${date}${m[5]}`;
  const hour = Number(m[3]);
  return `${date}, ${String(hour % 12 === 0 ? 12 : hour % 12)}:${m[4]} ${hour < 12 ? "AM" : "PM"} ET`;
}

/** "avgPointsFor" or "day_to_day" as words: "Avg points for", "Day to day". */
export function words(v: unknown): string | null {
  const s = str(v);
  if (s === null) return null;
  const spaced = s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** A game's status in words. */
export const statusWords = (v: unknown): string | null =>
  v === "in_progress" ? "In play" : words(v);

/** Feed text for display: no clause dashes. */
export const text = (v: unknown): string | null => {
  const s = str(v);
  return s === null ? null : plainProse(s);
};

/** "nfl:KC" → "KC". */
export const teamCode = (v: unknown): string | null => str(v)?.replace(/^[a-z]+:/, "") ?? null;

/** A score, first side then second, or null when either is missing. */
export function score(a: unknown, b: unknown): string | null {
  const x = count(a);
  const y = count(b);
  return x === null || y === null ? null : `${String(x)}–${String(y)}`;
}

/** A probability in basis points as a percentage, or null. */
export const chance = (v: unknown): string | null => {
  const n = bps(v);
  return n === null ? null : pct(n);
};

/** "10-3", or "6-6-1" with a tie; null without wins and losses. */
export function winLoss(v: unknown): string | null {
  const r = rec(v);
  const wins = count(r?.["wins"]);
  const losses = count(r?.["losses"]);
  const ties = count(r?.["ties"]) ?? 0;
  return wins === null || losses === null
    ? null
    : `${String(wins)}-${String(losses)}${ties > 0 ? `-${String(ties)}` : ""}`;
}

/** "3 games", "1 game". */
export const counted = (n: number, noun: string): string =>
  `${String(n)} ${noun}${n === 1 ? "" : "s"}`;

/** "+3", "−3" or "0", with the decimals asked for. */
export const signed = (n: number, decimals = 0): string =>
  `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(decimals)}`;

/** Words that mark a sentence as written for the model or the operator. */
const NOT_FOR_READERS =
  /_|\b(providerEventId|canonical|ingest\w*|tables?|query|the user|never|do not|quote|relay|pass|call|use|say|jsonb?|paid)\b/i;

/** The sentences of a note that are meant for a reader, or null when none is. */
export function readerNote(v: unknown): string | null {
  const s = text(v);
  if (s === null) return null;
  const kept = s
    .replace(/ in the canonical database/g, "")
    .replace(/([.!?])\s+/g, "$1\n")
    .split("\n")
    .map((x) => x.trim())
    .filter((x) => x !== "" && !NOT_FOR_READERS.test(x))
    .join(" ");
  if (kept === "") return null;
  const first = kept.charAt(0).toUpperCase() + kept.slice(1);
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

/** One game in a line: "A at B, Thu, Dec 10, 8:15 PM ET, Final 24–17". */
export function gameLine(v: unknown): string | null {
  const g: Rec | null = rec(v);
  const home = text(g?.["homeTeam"]);
  const away = text(g?.["awayTeam"]);
  if (g === null || home === null || away === null) return null;
  const started = g["status"] === "final" || g["status"] === "in_progress";
  const result = started ? score(g["awayScore"], g["homeScore"]) : null;
  const status = statusWords(g["status"]);
  return [
    `${away} at ${home}`,
    kickoff(g["kickoffEastern"]) ?? easternTime(g["startsAt"]),
    [status, result].filter((x) => x !== null).join(" ") || null,
  ]
    .filter((x) => x !== null)
    .join(", ");
}

/** "$1,250.00", or "−$3.20" below zero; null when the value is not a number. */
export function dollars(v: unknown, digits = 2): string | null {
  const n = num(v);
  if (n === null) return null;
  const amount = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${n < 0 && Number(Math.abs(n).toFixed(digits)) > 0 ? "−" : ""}$${amount}`;
}

const EXACT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 20,
});
/** A dollar amount to its last digit, for what is about to be confirmed: "$10.123456". */
export function exactDollars(v: unknown): string | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : num(v);
  return n === null || !Number.isFinite(n) || n < 0 ? null : `$${EXACT.format(n)}`;
}
/** Millionths, as the results count money and contracts, to the last digit: "31250000" → "31.25". */
export function exactUnits(raw: unknown): string | null {
  const s = str(raw);
  if (s === null || !/^\d{1,30}$/.test(s)) return null;
  const part = s.padStart(7, "0");
  const whole = BigInt(part.slice(0, -6)).toLocaleString("en-US");
  return `${whole}.${part.slice(-6).replace(/0{1,4}$/, "")}`;
}

/** A profit or loss with its sign: "+$3.20", "−$3.20"; null when the value is not a number. */
export function profit(v: unknown): string | null {
  const said = dollars(v);
  return said === null || said.startsWith("−") ? said : `+${said}`;
}

/** A server's reason as a sentence: "stake is above the limit" → "Stake is above the limit." */
export function sentence(v: unknown): string | null {
  const s = text(v);
  if (s === null) return null;
  const first = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

/** A number of contracts, two decimals at most. */
export const contracts = (v: unknown): string | null =>
  num(v)?.toLocaleString("en-US", { maximumFractionDigits: 2 }) ?? null;

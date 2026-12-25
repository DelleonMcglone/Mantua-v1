/**
 * Task 028 — the trade preview screen's pure half: the preview's shape as
 * the server sends it, how each number reads on screen and to a screen
 * reader (with its source), and the plain expiry line. The screen shows
 * the server's numbers as they are; it computes none. No urgency: the
 * expiry is a time, never a countdown.
 */

/** Plan B3 — a stored simulated routing run, as the server sent it. */
export interface RoutingRun {
  label: "Simulation";
  status: "filled" | "partly_filled" | "not_filled" | "not_routed" | "unfinished";
  reason: string | null;
  at: number;
  book: { snapshotId: number | null; receivedAt: number | null };
  venue: string;
  requested: number;
  routed: number;
  filled: number;
  limitPrice: number | null;
  averagePrice: number | null;
  feesUsd: number | null;
  totalUsd: number | null;
  fills: { price: number; contracts: number; feeUsd: number }[];
  notes: string[];
}

const RUN_STATUS: readonly unknown[] = [
  "filled",
  "partly_filled",
  "not_filled",
  "not_routed",
  "unfinished",
] satisfies RoutingRun["status"][];

/**
 * @param x what the server answered as a run
 * @returns the run, checked field by field: one odd field and none of it is shown
 * @throws in plain words when it is not a run the page can show
 */
export function routingRunOf(x: unknown): RoutingRun {
  const fields = (v: unknown): Record<string, unknown> =>
    typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  const number = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v);
  const maybe = (v: unknown): boolean => v === null || number(v);
  // The largest time a date can hold; beyond it a time cannot be written out.
  const time = (v: unknown): boolean => number(v) && Math.abs(v as number) <= 8.64e15;
  const list = (v: unknown, of: (e: unknown) => boolean): boolean =>
    Array.isArray(v) && v.every(of);
  const r = fields(x);
  const book = fields(r["book"]);
  const ok =
    r["label"] === "Simulation" &&
    RUN_STATUS.includes(r["status"]) &&
    (r["reason"] === null || typeof r["reason"] === "string") &&
    typeof r["venue"] === "string" &&
    time(r["at"]) &&
    maybe(book["snapshotId"]) &&
    (book["receivedAt"] === null || time(book["receivedAt"])) &&
    ["requested", "routed", "filled"].every((k) => number(r[k])) &&
    ["limitPrice", "averagePrice", "feesUsd", "totalUsd"].every((k) => maybe(r[k])) &&
    list(r["notes"], (n) => typeof n === "string") &&
    list(r["fills"], (f) => ["price", "contracts", "feeUsd"].every((k) => number(fields(f)[k])));
  if (!ok) throw new Error("the server's answer about the simulated run could not be read");
  return x as RoutingRun;
}

export const TRADE_PREVIEW_PATH = "/ops/preview";
export const isTradePreviewPath = (pathname: string): boolean =>
  pathname.replace(/\/+$/, "") === TRADE_PREVIEW_PATH;

export type Unit =
  | "usd"
  | "probability"
  | "price"
  | "contracts"
  | "usd_per_contract"
  | "share"
  | "count";
export interface Num {
  key: string;
  label: string;
  value: number | null;
  unit: Unit;
  source: { task: string; path: string };
  includes?: string;
}
export interface Section {
  id: string;
  title: string;
  numbers: Num[];
  notes: string[];
  warnings: string[];
}
export interface Confirm {
  side: string;
  size: number;
  limitPrice: number | null;
  totalCostUsd: number | null;
  maxLossUsd: number | null;
}
/**
 * Plan B2 — what the trade would do to the paper portfolio. Only when the
 * owner's switch is on: the preview then says `pending`, and the change is
 * asked for by itself, with its own time. It is not part of the recorded
 * preview.
 */
export type PortfolioChange = { status: "pending" } | ReadChange;
export type ReadChange = { asOf: number; optimizer: string | null } & (
  | { status: "unavailable"; reason: string }
  | {
      status: "available";
      accounts: number;
      change: { addedCostUsd: number };
      rows: ChangeRow[];
      ledger: { equityUsd: number; parts: { name: string; usd: number }[] };
      tradeoffs: { topic: string; text: string }[];
      responses: string[];
      notes: string[];
    }
);
export interface ChangeRow {
  key: string;
  label: string;
  unit: "usd" | "share" | "count";
  proposed: number | null;
  current: number | null;
  noAction: number | null;
}
export interface Preview {
  id: string;
  createdAt: number;
  expiresAt: number;
  settingsVersion: number;
  input: {
    contractId: string;
    accountId: string;
    kind: "market" | "limit";
    limitPrice: number | null;
    size: number;
  };
  callNotice: string | null;
  call: string;
  sections: Section[];
  blocked: string[];
  needsPassAcknowledgement: boolean;
  confirm: Confirm;
  refreshedFrom: string | null;
  changes: {
    key: string;
    label: string;
    before: number | string | null;
    after: number | string | null;
  }[];
  live: false;
  /** Absent when the capability is off: nothing about it is shown then. */
  portfolioChange?: PortfolioChange;
}

const obj = (x: unknown): Record<string, unknown> | null =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** A time a date can be made of. */
const time = (x: unknown): x is number => finite(x) && Math.abs(x) <= 8.64e15;
const all = (x: unknown, ok: (y: unknown) => boolean): boolean => Array.isArray(x) && x.every(ok);
const isText = (x: unknown): boolean => typeof x === "string";
const figure = (x: unknown): boolean => x === null || finite(x);

function isReadChange(x: unknown): x is ReadChange {
  const c = obj(x);
  if (!c || !time(c["asOf"]) || !(c["optimizer"] === null || isText(c["optimizer"]))) return false;
  if (c["status"] === "unavailable") return isText(c["reason"]);
  const ledger = obj(c["ledger"]);
  return (
    c["status"] === "available" &&
    finite(c["accounts"]) &&
    finite(obj(c["change"])?.["addedCostUsd"]) &&
    all(c["rows"], (r) => {
      const row = obj(r);
      return (
        row !== null &&
        isText(row["key"]) &&
        isText(row["label"]) &&
        ["usd", "share", "count"].includes(String(row["unit"])) &&
        [row["proposed"], row["current"], row["noAction"]].every(figure)
      );
    }) &&
    ledger !== null &&
    finite(ledger["equityUsd"]) &&
    all(ledger["parts"], (y) => isText(obj(y)?.["name"]) && finite(obj(y)?.["usd"])) &&
    all(c["tradeoffs"], (y) => isText(obj(y)?.["topic"]) && isText(obj(y)?.["text"])) &&
    all(c["responses"], isText) &&
    all(c["notes"], isText)
  );
}

/** What is shown when the change could not be had: a reason, and no figure. */
export const changeUnavailable = (reason: string): ReadChange => ({
  status: "unavailable",
  asOf: Date.now(),
  optimizer: null,
  reason,
});

/** @returns the change exactly as sent when it is whole, else that it is unavailable: never a part of one */
export const readChange = (x: unknown): ReadChange =>
  isReadChange(x) ? x : changeUnavailable("the server's answer could not be read");

/** @returns the preview with a change the screen can show, whatever was sent for it */
export function withReadableChange(p: Preview): Preview {
  const c: unknown = p.portfolioChange;
  if (c === undefined || obj(c)?.["status"] === "pending") return p;
  return { ...p, portfolioChange: readChange(c) };
}

/** @returns the preview once it was decided: what the trade would do is then history */
export function withoutChange(p: Preview): Preview {
  const { portfolioChange: _c, ...rest } = p;
  return rest;
}

const usd = (v: number, places = 2): string => `${v < 0 ? "−" : ""}$${Math.abs(v).toFixed(places)}`;

/** @returns the number as it reads on screen */
export function shown(n: Pick<Num, "value" | "unit">): string {
  const v = n.value;
  if (v === null) return "not available";
  if (n.unit === "usd") return usd(v);
  if (n.unit === "usd_per_contract") return `${usd(v, 3)} a contract`;
  if (n.unit === "probability" || n.unit === "share") return `${(v * 100).toFixed(1)}%`;
  if (n.unit === "price") return `${v.toFixed(2)} (${(v * 100).toFixed(1)}¢)`;
  if (n.unit === "contracts") return `${String(v)} contracts`;
  return String(v);
}

/** @returns what a screen reader says for the number: its label, value and source */
export const spoken = (n: Num): string =>
  `${n.label}: ${shown(n)}${n.includes ? `, ${n.includes}` : ""}. Source: ${n.source.task}.`;

/** @returns dollars to the last digit the ledger keeps, so parts shown add up to the total shown */
export function exactUsd(v: number): string {
  const [whole, cents = ""] = Math.abs(v).toFixed(6).split(".");
  return `${v < 0 ? "−" : ""}$${whole}.${cents.replace(/0{1,4}$/, "")}`;
}

/**
 * @returns a comparison row's figure as it reads on screen. A drawdown is held against the policy's
 * levels to the hundredth of a percent, so it is shown to that: 9.99% must not read as 10%.
 */
export const rowValue = (r: Pick<ChangeRow, "key" | "unit">, v: number | null): string =>
  v !== null && r.key === "drawdown_bad_week"
    ? `${(v * 100).toFixed(2)}%`
    : shown({ value: v, unit: r.unit });

/** @returns a comparison row in one sentence */
export const rowLine = (r: ChangeRow): string =>
  `${r.label}: ${rowValue(r, r.proposed)} with this trade, ${rowValue(r, r.current)} now, ${rowValue(r, r.noAction)} with no action`;

/** @returns when a figure was read, as a time */
export const readAt = (ms: number): string => `${new Date(ms).toISOString().slice(11, 19)} UTC`;

/** @returns the expiry, plainly: the time, not a countdown */
export function expiryLine(p: Pick<Preview, "expiresAt">, now: number): string {
  const time = new Date(p.expiresAt).toISOString().slice(11, 19);
  return now > p.expiresAt
    ? `This preview expired at ${time} UTC. Refresh it to see current prices before confirming.`
    : `This preview is valid until ${time} UTC, or until the price moves, whichever comes first.`;
}

/** @returns the confirmation step's restatement, one line per item */
export function restatement(c: Confirm): string[] {
  return [
    `Side: ${c.side} the outcome token`,
    `Size: ${String(c.size)} contracts`,
    `Price limit: ${c.limitPrice === null ? "none (market order)" : shown({ value: c.limitPrice, unit: "price" })}`,
    `Total cost: ${shown({ value: c.totalCostUsd, unit: "usd" })}`,
    `Maximum loss: ${shown({ value: c.maxLossUsd, unit: "usd" })}`,
  ];
}

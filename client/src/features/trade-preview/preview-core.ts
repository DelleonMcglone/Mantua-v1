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
 * Plan B2 — what the trade would do to the paper portfolio. The server sends
 * it only when the owner's switch is on; it is read for the response, with
 * its own time, and is not part of the recorded preview.
 */
export type PortfolioChange = { asOf: number; optimizer: string | null } & (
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

/** @returns a comparison row in one sentence */
export const rowLine = (r: ChangeRow): string =>
  `${r.label}: ${shown({ value: r.proposed, unit: r.unit })} with this trade, ${shown({ value: r.current, unit: r.unit })} now, ${shown({ value: r.noAction, unit: r.unit })} with no action`;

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

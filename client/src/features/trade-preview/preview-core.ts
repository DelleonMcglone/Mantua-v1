/**
 * Task 028 — the trade preview screen's pure half: the preview's shape as
 * the server sends it, how each number reads on screen and to a screen
 * reader (with its source), and the plain expiry line. The screen shows
 * the server's numbers as they are; it computes none. No urgency: the
 * expiry is a time, never a countdown.
 */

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

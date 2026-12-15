/**
 * Homepage and agent UX spec, P2 — what a usage event may be and how the
 * owner's summary is counted. Pure. The list is fixed: a name outside it
 * is refused, so free text can never reach the table.
 */
export const USAGE_EVENT_NAMES = [
  /** The first time the assistant is opened after a page load; carries the time since load. */
  "ask_first_open",
  /** The assistant opened from the floating button. */
  "ask_open_launcher",
  /** The assistant opened from the page's context button's home: Start Research. */
  "ask_open_research_cta",
  /** The assistant opened from the Sports Agent card (Create Agent). */
  "ask_open_agent_card",
  /** The page's own offer was pressed (Analyze this game, Review my positions). */
  "ask_context_used",
  /** The assistant was opened again after a message had been sent in it. */
  "ask_return",
  /** A message was sent to the research analyst (the count, never the text). */
  "ask_message_research",
  /** A message was sent to the Sports Agent (the count, never the text). */
  "ask_message_agent",
  /** Create Agent pressed on the home card. */
  "agent_create",
  /** Manage Agent pressed on the home card. */
  "agent_manage",
  /** A trade was submitted from the ticket. */
  "trade_submitted",
  /** A trade was submitted in a browser tab where a research question was asked first. */
  "trade_after_research",
] as const;

export type UsageEventName = (typeof USAGE_EVENT_NAMES)[number];
export const USAGE_SURFACES = ["desktop", "phone"] as const;
export type UsageSurface = (typeof USAGE_SURFACES)[number];

/** An hour: anything longer is a tab left open, not a time to interact. */
export const MAX_ELAPSED_MS = 3_600_000;

export interface UsageEvent {
  name: UsageEventName;
  surface: UsageSurface;
  elapsedMs: number | null;
}

/** The event a request body describes, or null if it is not one. */
export function parseUsageEvent(body: unknown): UsageEvent | null {
  if (typeof body !== "object" || body === null) return null;
  const { name, surface, elapsedMs } = body as Record<string, unknown>;
  if (!USAGE_EVENT_NAMES.includes(name as UsageEventName)) return null;
  if (!USAGE_SURFACES.includes(surface as UsageSurface)) return null;
  let elapsed: number | null = null;
  if (elapsedMs !== undefined && elapsedMs !== null) {
    if (typeof elapsedMs !== "number" || !Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
    elapsed = Math.min(Math.round(elapsedMs), MAX_ELAPSED_MS);
  }
  return { name: name as UsageEventName, surface: surface as UsageSurface, elapsedMs: elapsed };
}

export interface UsageCount {
  name: UsageEventName;
  total: number;
  desktop: number;
  phone: number;
}

export interface UsageSummary {
  days: number;
  counts: UsageCount[];
  /** Time from page load to the first opening of the assistant. */
  firstOpen: { samples: number; medianMs: number | null; within15s: number };
  /** Trades submitted after a research question in the same tab, of all trades submitted. */
  researchToTrade: { trades: number; afterResearch: number; share: number | null };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? upper : Math.round(((sorted[mid - 1] ?? 0) + upper) / 2);
}

export function summarizeUsage(
  rows: { name: string; surface: string; elapsedMs: number | null }[],
  days: number,
): UsageSummary {
  const counts: UsageCount[] = USAGE_EVENT_NAMES.map((name) => ({
    name,
    total: 0,
    desktop: 0,
    phone: 0,
  }));
  const byName = new Map(counts.map((c) => [c.name as string, c]));
  const firstOpens: number[] = [];
  for (const row of rows) {
    const count = byName.get(row.name);
    if (!count) continue;
    count.total += 1;
    if (row.surface === "phone") count.phone += 1;
    else count.desktop += 1;
    if (row.name === "ask_first_open" && row.elapsedMs !== null) firstOpens.push(row.elapsedMs);
  }
  const trades = byName.get("trade_submitted")?.total ?? 0;
  const afterResearch = byName.get("trade_after_research")?.total ?? 0;
  return {
    days,
    counts,
    firstOpen: {
      samples: firstOpens.length,
      medianMs: median(firstOpens),
      within15s: firstOpens.filter((ms) => ms < 15_000).length,
    },
    researchToTrade: {
      trades,
      afterResearch,
      share: trades > 0 ? afterResearch / trades : null,
    },
  };
}

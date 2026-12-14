/**
 * The notification bell's rules, pure (owner, 2026-12-13): the three
 * filters, the label under each row, how long ago it happened, and which
 * rows are new enough to show as a toast.
 */
export interface InboxItem {
  id: string;
  /** trades | positions | games | agent | settlement | system */
  topic: string;
  /** live | paper */
  mode: string;
  /** info | success | warning | error */
  tone: string;
  title: string;
  body: string;
  /** In-app address opened on click (lib/launch-route.ts). */
  url: string;
  createdAt: string;
  read: boolean;
  /** What the agent did, for a row that is an agent action. */
  detail?: AgentDetail | null;
}

/** The record kept with an agent's action (server: lib/notifications/agent-detail.ts). */
export interface AgentDetail {
  status: "executed";
  action: string;
  previousExposureUsd: number | null;
  currentExposureUsd: number | null;
  reason: string | null;
  trigger: string | null;
  authorization: string | null;
  executionMode: string;
  marketSource: string | null;
  reference: string | null;
}

/**
 * @param previous exposure before the action, dollars
 * @param current exposure after it
 * @returns the change in words, or null when either is unknown or nothing changed
 */
export function exposureChange(previous: number | null, current: number | null): string | null {
  if (previous === null || current === null || previous === current) return null;
  if (previous === 0) return "New exposure";
  if (current === 0) return "Exposure closed";
  const pct = Math.round((Math.abs(current - previous) / previous) * 100);
  return `${String(pct)}% ${current < previous ? "reduction" : "increase"} in exposure`;
}

export const INBOX_PREF_TOPICS = [
  "trades",
  "agent",
  "positions",
  "games",
  "settlement",
  "summary",
  "approval",
  "market",
] as const;
export type InboxPrefTopic = (typeof INBOX_PREF_TOPICS)[number];
export type InboxPrefs = Record<InboxPrefTopic, boolean>;

export const INBOX_PREF_LABELS: Record<InboxPrefTopic, { label: string; detail: string }> = {
  trades: {
    label: "Trade confirmations",
    detail: "Live and paper trades, once they are filled.",
  },
  agent: {
    label: "Agent position adjustments",
    detail: "Each position your agent opens, changes, hedges or closes.",
  },
  positions: {
    label: "Risk and price alerts",
    detail: "Every 10¢ a side you hold moves from your entry.",
  },
  games: { label: "Game events", detail: "Kickoff and the final for games you hold." },
  settlement: { label: "Market settlements", detail: "Results, and winnings ready to claim." },
  approval: {
    label: "Agent authorization requests",
    detail: "When your agent has prepared an action and is waiting for you to confirm it.",
  },
  market: {
    label: "Market probability changes",
    detail: "When the line on a game you hold moves 5 points or more in a day.",
  },
  summary: {
    label: "Daily portfolio summary",
    detail: "Once a day, a count of your trades, agent actions and settlements.",
  },
};

export const INBOX_FILTERS = [
  { id: "all", label: "All activity" },
  { id: "trades", label: "Trades" },
  { id: "agent", label: "Agents" },
] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number]["id"];

/**
 * @param item a notification
 * @param filter the open tab
 * @returns whether the row belongs under that tab; settlements count as trades
 */
export function matchesFilter(item: InboxItem, filter: InboxFilter): boolean {
  if (filter === "all") return true;
  if (filter === "agent") return item.topic === "agent" || item.topic === "approval";
  return item.topic === "trades" || item.topic === "settlement";
}

const LABELS: Record<string, string> = {
  trades: "Trade",
  agent: "Agent activity",
  positions: "Risk management",
  settlement: "Settlement",
  games: "Game",
  system: "System",
  summary: "Daily summary",
  approval: "Authorization",
  market: "Market intelligence",
};

/**
 * @param item a notification
 * @returns the small label under it; paper activity always says so
 */
export function labelOf(item: InboxItem): string {
  const label = LABELS[item.topic] ?? "Activity";
  if (item.mode !== "paper") return label;
  return item.topic === "trades" ? "Paper trade" : `${label} · Paper`;
}

/**
 * @param iso when it happened
 * @param nowMs the current time
 * @returns "Just now", "4 minutes ago", "1 hour ago", "3 days ago"
 */
export function timeAgo(iso: string, nowMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000));
  if (!Number.isFinite(seconds) || seconds < 60) return "Just now";
  const say = (n: number, unit: string) => `${String(n)} ${unit}${n === 1 ? "" : "s"} ago`;
  if (seconds < 3600) return say(Math.floor(seconds / 60), "minute");
  if (seconds < 86_400) return say(Math.floor(seconds / 3600), "hour");
  return say(Math.floor(seconds / 86_400), "day");
}

/**
 * Which rows to show as a toast after a refresh: unread rows that were not
 * in the list before. The first load shows none, so opening the app never
 * replays old notifications.
 *
 * @param known the ids seen so far, or null before the first load
 * @param items the refreshed list, newest first
 * @returns the new unread rows, oldest first, at most three
 */
export function newArrivals(
  known: ReadonlySet<string> | null,
  items: readonly InboxItem[],
): InboxItem[] {
  if (known === null) return [];
  return items
    .filter((i) => !i.read && !known.has(i.id))
    .slice(0, 3)
    .reverse();
}

/** The badge on the bell: nothing at zero, "9+" past nine. */
export function badgeText(unread: number): string | null {
  if (unread <= 0) return null;
  return unread > 9 ? "9+" : String(unread);
}

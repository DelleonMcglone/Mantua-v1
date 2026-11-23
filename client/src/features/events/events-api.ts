import { API_BASE } from "@/lib/api.ts";
import type { EventsView } from "./events-core.ts";

/**
 * Task 031 — the operator's events API. The operator key is typed into the
 * page, kept in memory for the page's life only (never stored), and sent
 * as the bearer token. Read-only.
 */
export async function loadEvents(key: string, hours: number): Promise<EventsView> {
  const res = await fetch(`${API_BASE}/api/ops/events?hours=${String(hours)}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  const data = (await res.json().catch(() => ({}))) as EventsView & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${String(res.status)}`);
  return data;
}

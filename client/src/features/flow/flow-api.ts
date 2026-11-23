import { API_BASE } from "@/lib/api.ts";
import type { DecisionView, ListItem, Origin, Runnable, SlateRow, Watched } from "./flow-core.ts";

/**
 * Task 033 — the decisions API from the flow page. Operator endpoints: the
 * key is typed into the page once, kept in memory only and sent as the
 * bearer token to every panel on the page (steps, preview, chat).
 */
async function call<T>(key: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${String(res.status)}`);
  return data;
}
const enc = encodeURIComponent;

export const flowApi = {
  list: (key: string) => call<{ decisions: ListItem[] }>(key, "/api/ops/decisions"),
  open: (
    key: string,
    b: {
      gameId: string;
      contractId: string | null;
      side: "yes" | "no" | null;
      origin: Origin;
      conversationId?: string | null;
    },
  ) => call<{ resumed: boolean; view: DecisionView }>(key, "/api/ops/decisions", b),
  get: (key: string, id: string) => call<DecisionView>(key, `/api/ops/decisions/${enc(id)}`),
  step: (key: string, id: string, kind: Runnable, contractId: string | null) =>
    call<{ result: unknown; view: DecisionView }>(key, `/api/ops/decisions/${enc(id)}/steps`, {
      kind,
      contractId,
    }),
  monitor: (key: string, id: string) =>
    call<Record<string, unknown>>(key, `/api/ops/decisions/${enc(id)}/monitor`),
  byContract: (key: string, contractId: string) =>
    call<{ decisionIds: string[] }>(key, `/api/ops/decisions/by-contract/${enc(contractId)}`),
  watchlist: (key: string) => call<{ watchlist: Watched[] }>(key, "/api/ops/watchlist"),
  watch: (key: string, action: "add" | "remove", gameId: string, contractId: string | null) =>
    call<{ watchlist: Watched[] }>(key, "/api/ops/watchlist", { action, gameId, contractId }),
  /** This week's contracts and calls (Task 020's slate assessment); slow, so loaded on request. */
  slate: (key: string) =>
    call<{ note: string | null; rows: SlateRow[] }>(key, "/api/ops/decisions/slate"),
};
